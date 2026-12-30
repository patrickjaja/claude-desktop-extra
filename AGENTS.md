# AGENTS.md - Project Guidelines

## Project Overview

This project repackages Anthropic's **official Claude Desktop Linux `.deb`** for the distros Anthropic does not ship (Arch via our own pacman repo, Fedora/RHEL via RPM, NixOS, AppImage, plus our own Debian/Ubuntu `.deb`). It applies JavaScript patches to the official build's `app.asar` to add Linux-only value-adds (Computer Use, custom themes, multi-profile, Quick Entry) and Linux fixes.

The official `.deb` (apt repo `https://downloads.claude.ai/claude-desktop/apt`) bundles its own **Electron** (authoritative source: the deb tree's `usr/lib/claude-desktop/version` file) and a **native Cowork VM backend**. We download it, verify GPG + SHA256, extract it, patch its `app.asar`, and repackage. We do not pin Electron or rebuild node-pty (both ship pre-built in the `.deb`). The one exception is NixOS: that package runs nixpkgs Electron, pinned by major in `flake.nix` (`electron_<major>`), and `packaging/nix/package.nix` fails the build when that major differs from the `.deb`'s `usr/lib/claude-desktop/version`.

**Layout invariant (2026-07-13):** every package ships the `.deb`'s `usr/lib/claude-desktop/` tree **verbatim** (binary renamed `claude-desktop` -> `claude`; patched `resources/app.asar` exe-adjacent; our CU bridges added to `resources/`). Electron auto-loads the adjacent asar - the official build's `OnlyLoadAppFromAsar` + `EnableEmbeddedAsarIntegrityValidation` fuses are on (integrity is not enforced on Linux, which is why a patched asar boots). The launcher passes NO asar on the command line, so `process.resourcesPath` and `app.isPackaged` behave exactly as on the stock Anthropic `.deb`. Never add a patch that redirects resource paths; put bundled files at their upstream `resources/` position instead. On NixOS the nixpkgs Electron dist is merged with our `resources/` into one directory to preserve the same adjacency.

- **Target platform:** Linux only (X11, Wayland, XWayland). No macOS/Windows code.
  One exception: custom models (`js/custom_models_main.js`, and its forwarder module `js/custom_models_gateway.js`) and the Extra settings page (`js/extra_settings_main.js`, `js/extra_settings_page.js`) also load on `win32`, together with the shared IPC sender check both consult (`js/sender_guard.js`) and the Ollama context probe they share (`js/ollama_probe.js`), so the downstream Windows build ([stratosjl/claude-desktop-extra](https://github.com/stratosjl/claude-desktop-extra)) carries them unedited. Keep those win32 branches behind their platform checks and their tests green; they must never change Linux behavior. Do not add Windows code anywhere else.
- **Architectures:** x86_64 (primary) and aarch64.
- **glibc floor:** 2.34 (RHEL 9 / Ubuntu 22.04). Debian 11 is not supported. If upstream's `claude-native-binding.node` asks for a glibc above 2.34 through weak symbols only (v2.19675.1 did, for GLIBC_2.39; v2.26454.0 tops out at 2.34), `scripts/fix-native-glibc-floor.py` marks those version-needs weak at build time; a strong symbol above the floor fails the build, and CI asserts the result.
- **Native binaries we ship** (the four Computer Use bridges) build for x86_64 AND aarch64, each with a stated glibc floor or as static musl; CI verifies with `objdump -T | grep GLIBC_`. A new native binary picks the floor of its minimum viable distro.
- **RPM caveat:** the spec excludes the bundled tree from rpm's automatic ELF dependency generator (`__requires_exclude_from` in `packaging/rpm/claude-desktop-extra.spec`); without it the bridges' glibc-2.39 symbols block install on RHEL 9. CI's rockylinux:9 install test guards this.

The full distro, session-type, input/screenshot backend and per-bridge glibc tables live in the `/linux` skill (`.claude/skills/linux/SKILL.md`).

**Key constraint:** the official `.deb` re-minifies between releases. Every minified variable name, function signature, and feature flag can change, so patches and docs must be re-validated on each upstream update.

## Commands

```bash
./scripts/build-local.sh                      # Arch: download latest official .deb, patch, package
./scripts/build-local.sh --version 1.17282.0  # a specific upstream version
./scripts/build-local.sh --deb /path/to/claude-desktop_amd64.deb
./scripts/build-ubuntu-local.sh               # Ubuntu/Debian
./scripts/build-fedora-local.sh               # Fedora/RHEL
# local builds skip the Electron smoke test; opt in with --smoke-test (or SKIP_SMOKE_TEST=0). CI always runs it.
# local builds compress with pigz when installed (faster); --reproducible keeps byte-reproducible gzip -n -9, which CI always uses.

cd patches && make -j"$(nproc)" && cd ..      # compile all Nim patches
python3 scripts/check-upstream-absorbed.py tmp/app.asar.contents \
  tmp/extract/usr/lib/claude-desktop/resources/ion-dist.asar   # absorption probe (~45 s, pristine extract)
bash scripts/run-feature-tests.sh <community|core|linux>  # feature harnesses for the category you touched
./scripts/validate-patches.sh ./tmp/app.asar.contents
node --check <patched.js>
# census gates need a PATCHED tree (the dir apply_patches.py patched, holding .vite/build/index*.js):
python3 -I scripts/check-predicate-consumers.py <patched tree>
python3 -I scripts/check-refusal-strings.py <patched tree>   # add --strict to fail on warnings too (/update)
bash scripts/check-native-dlopen-names.sh <claude-native-binding.node>   # the libraries it opens at run time are the pinned ones
bash scripts/check-arch-depends.sh build/claude-desktop-extra-*.pkg.tar.zst   # Arch: every linked library's owner is in depends
```

Where each check runs:
- **Commit:** `.githooks/pre-commit` runs `nph --check`, `nim check` and `shellcheck -S error` on staged files, and the landing-page catalogue sync when `docs/patches.md`, `site/index.html` or `js/extra_settings_page.js` is staged.
- **Task end** (any change under `patches/` or `js/`, budget under 90 s): `make`, the absorption probe against a fresh extract, and the feature tests for the touched category. A patch that touches Computer Use or session/platform gates also runs the two census commands above against a patched scratch copy.
- **Build** (local + CI): `scripts/build-patched-tarball.sh` runs the probe, the orchestrator, `node --check` per chunk, the predicate and refusal censuses ([docs/census-gates.md](docs/census-gates.md)) and the native module's run-time library name check (`scripts/check-native-dlopen-names.sh`, x86_64 and aarch64).
- **CI:** all of the above plus the full harness suite, sibling-noop check, jsonc template sync, the landing-page patch catalogue sync (`scripts/check-site-catalog-sync.sh`: `site/index.html` renders every row of `docs/patches.md`; after editing that file run `python3 -I scripts/gen-site-patch-catalog.py --write`), `desktop-file-validate`, the smoke test, the Nix launch smoke (`scripts/ci-nix-launch-smoke.sh` in the `test-nix` job), the offline `scripts/tests/ci/test-auto-update-publish.sh` for the auto-update publish step, the Arch depends check (`scripts/check-arch-depends.sh` in `test-pkgbuild`: every library the shipped programs link belongs to a package named directly in `depends`; its offline test is `scripts/tests/ci/test-check-arch-depends.sh`) and the offline test of the run-time library name check, `scripts/tests/ci/test-check-native-dlopen-names.sh`. After a release, `verify-install-channels` (defined once in `.github/workflows/verify-install-channels.yml`) runs the README install commands (apt, dnf, pacman, AUR, nix) in fresh containers via `scripts/verify-install-channel.sh`; changing an install command in the README changes what CI tests. `weekly-install-test.yml` runs the same job every Monday against the latest release and opens the issue "Weekly install test failed" when a distro broke a published package (start it by hand with `gh workflow run weekly-install-test.yml`). The weekly workflow additionally runs a Gentoo job (`scripts/verify-install-channel.sh gentoo` in `gentoo/stage3`, the README's Gentoo block, a third party's overlay), which is weekly only and never part of the release run; its offline tests are `scripts/tests/ci/test-verify-install-channel-gentoo.sh` and `scripts/tests/ci/test-weekly-install-test.sh`.

## Adding a feature

1. Clone the repo and run `./scripts/build-local.sh`.
2. Choose the patch's scope using [Choosing where a patch belongs](#choosing-where-a-patch-belongs). Identify the behavior being changed and all affected consumers before implementing it.
3. Write one patch following [Adding your own feature](docs/patches.md#adding-your-own-feature). A fix serving an existing optional feature belongs in that feature's patch.
4. Rebuild and check the feature in the app. For optional behavior, test with the switch both on and off: switching it off must preserve upstream behavior for the affected path.
5. Open a PR.

### Choosing where a patch belongs

Classify a patch by its effect, not by how internal its hook is:

- **`patches/core/`** is reserved for shared plumbing that other patches build on, such as Extra settings pages, flag overrides and profile separation. A core patch must not independently change upstream behavior. Touching an internal mechanism does not make a patch core.
- **`patches/community/`** contains optional behavior changes, gated by a feature switch.
- A fix that only serves an existing optional feature belongs in that feature's own patch and follows its switch, even when it hooks into shared upstream internals.
- **`patches/linux/`** remains for Linux compatibility fixes under the existing project policy; it is not a fallback for optional feature changes.

**Example:** additional `turnCompleted` events needed by Auto-fix notices belong in the Auto-fix notices patch, behind its switch, not in a standalone core patch. Those events also reach upstream's own Auto-fix ledger. Tests must cover both the enabled behavior and preservation of upstream behavior when the switch is off.

Relevant files for this example (plain links on purpose: this file is loaded into every agent session, so read them when the task needs them):

- Shared notice switch: [`js/extra_settings_main.js`](js/extra_settings_main.js) (`__cdbAutoFixMergeReadyEnabled`)
- Feature-owned completion patch: [`patches/community/add_feature_autofix_merge_ready.nim`](patches/community/add_feature_autofix_merge_ready.nim)
- Post-merge notice integration: [`patches/community/add_feature_autofix_post_merge.nim`](patches/community/add_feature_autofix_post_merge.nim)
- Batch receipt regression tests, including switch-off behavior: [`scripts/tests/community/test-autofix-batch-receipts.mjs`](scripts/tests/community/test-autofix-batch-receipts.mjs)
- Notice behavior and lifecycle: [docs/autofix-merge-ready.md](docs/autofix-merge-ready.md) and [docs/autofix-post-merge.md](docs/autofix-post-merge.md)

The project skills in `.claude/skills/` (`/update`, `/fresh-upstream`, `/debug`, `/linux`, ...) are optional helpers for Claude Code users.

## Patch strictness rules

Match JS identifiers with `[\w$]+`, never bare `\w+`: minified names can contain `$` (`F$e`, `$S`). Search extracted bundles with `grep -a` (they contain NUL bytes; `rg -a --no-ignore` can silently find nothing).

**Every sub-patch MUST succeed or the whole patch script MUST fail (exit 1).** This is critical because:

- A failed sub-patch means the upstream code changed - the pattern no longer matches
- Silent failures hide regressions that only surface as broken features at runtime
- The correct response to a failed match is *investigation*, not silent acceptance

**Required pattern for multi-patch Nim scripts:**

```nim
const EXPECTED_PATCHES = 5  # A, B, C, D, E
var patchesApplied = 0

# ... each successful sub-patch increments patchesApplied ...

if patchesApplied < EXPECTED_PATCHES:
  echo &"  [FAIL] Only {patchesApplied}/{EXPECTED_PATCHES} patches applied"
  quit(1)
```

**Rules:**
1. Count expected patches and require ALL to succeed (or be detected as "already applied")
2. Never use `[WARN]` + continue for a patch that doesn't match - use `[FAIL]` and don't increment the counter
3. "Already patched" detection (idempotency) counts as success - increment the counter. **But it MUST be a positive assertion that the desired end-state is present** (see Rule 6).
4. When a patch fails after an upstream update, investigate why:
   - **Pattern changed:** The minified variable names shifted - update the regex
   - **Code refactored:** The target code was restructured - rewrite the patch approach
   - **Feature removed:** The code we patched no longer exists - the patch can be removed
   - **Feature upstreamed:** Anthropic added native Linux support - **remove the patch** (`git rm`). Once there is nothing of ours left to inject, the patch only asserts upstream's own behavior; we keep only patches that modify the bundle. Do NOT convert it to a regression guard.
5. Never add a new patch with `[WARN]`-on-failure or `patchesApplied == 0` as the only check

6. **No false success reporting - an `[OK]`/"already patched" line must never be backed by a false premise.**
   A patch must report success only when it has *positively verified* the desired end-state exists in the
   output. The classic trap is an idempotency check that keys off the **absence** of the old pattern:

   This governs the "already patched" (idempotency) branch of an **active** patch - one that injects
   something. It must check that its own injected result is present, not that the old pre-patch pattern
   is merely gone. (Example uses a hypothetical patch that injects `__cdbInjectedMarker` before a call.)

   ```nim
   # BAD - reports "already patched" the moment upstream refactors the old code away,
   # even if OUR injection was NEVER applied. The [OK] is a lie.
   if "oldUpstreamPattern" notin result:
     echo "  [INFO] already patched"; return

   # GOOD - assert OUR injected end-state is actually present; fail loud if it is not.
   if result.contains(re2"__cdbInjectedMarker\([\w$]+\)"):
     echo "  [OK] injection already present (idempotent)"; return
   raise newException(ValueError, "neither old pattern nor our injection found - re-audit")
   ```

   Rules of thumb:
   - "Already patched" / "already applied" must check for the **patched result** (the string/shape the
     patch produces, or the behavior it guarantees), NOT merely that the pre-patch pattern is gone.
     "Old pattern absent" ≠ "new behavior present" - those diverge the instant upstream refactors.
   - If a feature was upstreamed and there is nothing left to rewrite, **remove the patch** (`git rm`) -
     see Rule 4. A patch that changes nothing in the bundle and only asserts upstream's own behavior is
     forbidden; pure assert-only "regression guard" patches were retired 2026-07-15. This rule
     (positive-end-state assertion for idempotency) still governs the "already patched" branch of
     **active** patches - those that DO inject: they must verify the patched result is present, not merely
     that the pre-patch pattern is gone.
   - Every `[OK]`/`[INFO]` success message must correspond to a real, checked fact. If you cannot assert
     the fact, you must `[FAIL]`. Silence and false-positives are worse than a loud build failure.

**When the absorption probe blocks** (`scripts/check-upstream-absorbed.py`, runs before any patch applies):
- **ABSORBED / PARTIAL:** audit deeply - confirm upstream ships the *same behavior on Linux*, not just a string that looks like our end state (read the new code path, check the platform gate, spot-check a real install if user-visible). Then `git rm` the patch (or drop the sub-patch), bump `EXPECTED_PATCH_COUNT`, update `docs/patches.md` and `CHANGELOG.md`. ABSORBED can also mean an earlier patch of ours already produces the result: that is a redundant patch, same treatment.
- **FAILED is not a removal signal.** A patch that no longer finds its target is re-fitted, unless the audit shows the feature was upstreamed.

Also enforced:
- A patch writes only its own `@patch-target`. The orchestrator stages each target alone, so a sibling write is a silent no-op (`bash scripts/check-patch-sibling-noop.sh`).
- The count pins `EXPECTED_PATCH_COUNT` (`scripts/apply_patches.py`) and `EXPECTED_TEST_HARNESSES` (`scripts/run-feature-tests.sh`) only change in the commit that adds or `git rm`s the file.
- Every patched JS part must pass `node --check`.
- Loosening a gate (an `IDEMPOTENCY_EXCEPTIONS` entry in `scripts/check-upstream-absorbed.py`, a lowered count, a census `allowlist` / `coveredSites` / `envSites` / `transitiveIgnore` entry or `accepted` refusal pin, a raised census count, a `PINNED` or `IGNORED` entry in `scripts/check-native-dlopen-names.sh`) needs @patrickjaja in the commit. In an automated update PR the maintainer's merge is the sign-off: the session lists such entries, removed patches and new patches under "Needs maintainer sign-off" and never writes `@patrickjaja` into a commit.

## Debugging patch failures

Always work against a **freshly extracted, pristine** bundle in `./tmp/` (re-extract if it is older than today; stale extracts have different minified names). The main bundle is code-split: `index.js` is a loader stub, the code lives in `index.chunk-<hash>.js` + `index.pre.js`, so search across `.vite/build/index*.js`; the orchestrator stages stub + chunks as ONE file and splits it back after patching. The step-by-step (extract, re-fit a pattern, test one patch, audits) is the `/update` skill: `.claude/skills/update/SKILL.md`.

## Version-sensitive artifacts

These embed assumptions about upstream internals and **must be challenged on every release**:

| File | What's fragile | Update workflow |
|------|---------------|-----------------|
| `patches/{linux,community,core}/*.nim` | Regex patterns matching minified JS | Build fails -> fix patterns -> `make` -> `node --check` |
| `baseline/CLAUDE_FEATURE_FLAGS.md` | Function names, GrowthBook IDs, architecture details | Feature flag audit (`/update` skill) |
| `docs/patches.md` | The patch catalog: one table per `patches/` subdirectory, each row linking `patches/<group>/<name>.nim` | Review after patches are fixed |
| `README.md` | Feature descriptions and the per-directory patch counts. **NOT** install command version numbers (CI updates those) | Review after patches are fixed |
| `baseline/CLAUDE_BUILT_IN_MCP.md` | Built-in MCP server names, registration patterns | Check `registerInternalMcpServer` calls in new JS |
| `js/extra_settings_main.js` (`__cdbEx_DEPLOY_KEYS`) | The managed-settings key catalog the Extra -> Deployment panel renders, pinned from the bundle's zod schema; also the port of the 3p-dir resolver and mode decision | ``rg -ao 'flatKey:[`"][A-Za-z0-9_]+[`"]' tmp/app.asar.contents/.vite/build/managedConfigSchemas.js \| sort -u`` and diff against the catalog; `node scripts/tests/core/test-deployment-main.mjs` |
| `kwin-portal-bridge/src/teach_overlay.rs` (`TeachStepPayload`) | **Note (v18.19841.1):** Teach Mode (`onTeachStep`) was removed upstream in v18.19841.1 (0 hits). Previously: `js/executor_linux.js` forwarded upstream's teach-step payload verbatim and the Rust side requires `explanation`. Maintained in `patrickjaja/kwin-portal-bridge` (our fork of mosi0815's original; CI builds that fork's HEAD) | ``grep -ao 'onTeachStep({[^}]*}' <new-bundle-concat>`` (0 hits as of v18.19841.1); if Teach Mode returns, keys must match `explanation` / `nextPreview` / `anchorLogical` |
| `js/executor_linux.js` (`__coldFrame`) | A second copy of kwin-portal-bridge's `compute_target_dims` (long edge <= `1568` px, at most `1150000` px of the physical size, aspect kept, never upscaled): upstream's own pixels-mode mapping (sub-patch 5e) reads a coordinate that arrives before any screenshot in that frame. A changed rule in the bridge is a click off target after an app restart on KDE Wayland, on a green build | `grep -n 'MAX_LONG_EDGE\|MAX_PIXELS\|fn compute_target_dims' -A18 src/capture.rs` in `patrickjaja/kwin-portal-bridge` must still show those two constants and that formula; `node scripts/tests/linux/test-cu-cold-coords.mjs` ([3]) |
| `js/cu_mode_preamble.js` (`__cdbCuWlrootsVerdict`) | The wlroots-bridge `doctor` fields the bridge choice on other wlroots compositors reads (`contract`, `backend_reachable`, `session_match`, `globals.foreign_toplevel_wlr`): a renamed field makes every such session stay on the fallback on a green build | `bash scripts/check-bridge-contract.sh --wlroots-caps <path to wlroots-bridge>` (run by the build; pins only `foreign_toplevel_wlr`, as a string in the binary), `bash scripts/check-bridge-contract.sh <directory with the bridges>` (run by CI; its `doctor` test checks `contract`, `backend_reachable` and `session_match`, and it repeats the wlroots check) and `node scripts/tests/linux/test-cu-wayland-announce.mjs` |
| `flake.nix` + `flake.lock` (Electron major pin), `scripts/ci-nix-launch-smoke.sh`, `scripts/nix-build-local.sh` | The Nix package runs nixpkgs Electron, not the bundled one: it must contain every Electron API the bundle calls, so a newer major, or an API added or backported in a later minor, breaks Nix on a green non-Nix build. The launch smoke depends on upstream's main.log wording `[startup-perf] shell page (the main window's own page, under the claude.ai view) timeline, read at` (pass) and `had not finished loading` / `timeline could not be read` / `more than a minute has passed, so no window events or shell page line will follow` (fail); a rewording turns test-nix red on timeout. The smoke also turns test-nix red when the audio module (`claude-native-binding.node`) or a bridge names a run-time-opened library that is not in its RPATH (names from `scripts/check-native-dlopen-names.sh --list`); the module's `libgdk-3.so.0` needs no entry only because the app's main process has GTK mapped, which the smoke checks on every run | Compare `cut -d. -f1 tmp/extract/usr/lib/claude-desktop/version` with the `electron_<major>` pin; on a move bump the pin and run `nix flake update nixpkgs`, then prove with `bash scripts/nix-build-local.sh <new release tarball>` (`/update` on CI: `tmp/auto-update/build/claude-desktop-<version>-1-linux.tar.gz`; it prints the out path and leaves the tree untouched; `package.nix` enforces the major). Plain `nix build .#claude-desktop` builds the last published tarball, not the new one. Check the smoke wording with ``grep -ao 'shell page (the main window[^"`]*\|more than a minute has passed[^"`]*' tmp/app.asar.contents/.vite/build/index*.js`` and run `bash scripts/ci-nix-launch-smoke.sh <nix out>` with xvfb-run, `readelf` and `sed` on PATH (in a `nixos/nix` container: `nixpkgs#xvfb-run`, `nixpkgs#util-linux.bin` for `setsid`, `nixpkgs#binutils`, `nixpkgs#gnused`). For a new Electron API in the bundle, check its "added in" (Electron release notes) against the locked nixpkgs Electron: ``gh api 'repos/NixOS/nixpkgs/contents/pkgs/development/tools/electron/info.json?ref=<locked rev>' -H 'Accept: application/vnd.github.raw'`` |
| `packaging/nix/background-display.nix` | Pins upstream DATA for the NixOS background display's Claude in Chrome manifest: the three extension IDs (`browser.claudeExtensionIds`), the manifest name `com.anthropic.claude_browser_extension` and the native host's path `lib/claude-desktop/resources/chrome-native-host` in the package. A change is a browser that never reaches Claude on a green build | ``grep -aohE '[A-Za-z0-9_$]+="[a-p]{32}",[A-Za-z0-9_$]+="[a-p]{32}",[A-Za-z0-9_$]+="[a-p]{32}",[A-Za-z0-9_$]+="com\.anthropic\.[a-z_]+",[A-Za-z0-9_$]+="[a-z-]+"' tmp/app.asar.contents/.vite/build/index*.js`` (cross-check ``grep -aoh 'allowed_origins:\[[^]]*\]'``) must print the module's three IDs, the manifest name and `chrome-native-host`; `tmp/extract/usr/lib/claude-desktop/resources/chrome-native-host` must exist |
| `baseline/predicate-consumers.json` | Consumers of upstream's session/Computer Use predicates (a new consumer = a Linux/Wayland decision our patches may not cover); hand-edited | `python3 -I scripts/check-predicate-consumers.py <patched tree>` must exit 0; red: audit the new path, patch at the definition or add a reviewed entry ([docs/census-gates.md](docs/census-gates.md)) |
| `baseline/refusal-strings.json` | Every upstream Linux/Wayland/Xorg/platform refusal string with its status; hand-edited | `python3 -I scripts/check-refusal-strings.py <patched tree>` must exit 0 (fails on strong-topic strings and regressed pins, warns on the rest; `/update` runs it with `--strict`); red: new string or stale verify regex, see [docs/census-gates.md](docs/census-gates.md) |
| `scripts/check-native-dlopen-names.sh` (`PINNED` / `IGNORED`) | The library names Anthropic's `claude-native-binding.node` opens at run time, which no dependency generator sees. They are read from the file's strings, so a name the module assembles at run time is not seen | `bash scripts/check-native-dlopen-names.sh <claude-native-binding.node>` (run by the build). New name: a packaging decision for every format (Nix RPATH, Arch `depends`, deb and rpm metadata, docs), then `PINNED`; ordinary text: `IGNORED` (it applies to every file `--list` reads, the dynamic bridges in the Nix smoke included). Stale pin: drop its dependency or say why it stays, then drop the pin. Offline test: `bash scripts/tests/ci/test-check-native-dlopen-names.sh` |
| `baseline/SETTINGS_NAV_CAPTURE.md` | The Extra group in claude.ai's Settings dialog (remote code): the nav shape, the three dialog layouts (nav column, tabs, one page at a time) and the pane marker `data-perf-region="settings_panel"` that `findPane` in `js/extra_settings_page.js` mounts through (structure search as fallback) | Run the `grep` recipe in that file on the new extract; after a claude.ai change, read the `[ExtraSettings] nav shape` line in `claude-patches.log`; `node scripts/tests/core/test-extra-settings-dom.mjs` |
| `baseline/SIDE_PANEL_THEME_ANCHORS.md` | Themes: the side panel's code-theme ground, which the theme engine overrides in upstream's tabbed side panel | Re-run the console recipe in that file against the new build |
| `baseline/FILES_QUICK_OPEN_ANCHORS.md` | Files quick-open anchors and the `[cdb-qopen]` warning keys | Re-run its console recipes; `grep -oE 'of [A-Za-z0-9_$]+\.search\(' tmp/app.asar.contents/.vite/build/file-index-worker/fileIndexWorker.js` must hit exactly once (`of this.index.search(` until v5.x, a local since v6.28899.2) |
| `baseline/AUTO_ARCHIVE_GRACE_WEB_ANCHORS.md` | 1P archive-grace UI: the claude.ai hold-notice and session-rail anchors (fiber props `{hold, sessionRef}` / `{session, pullRequests, outputsSession}`) and the `[archive-grace-ui]` warning keys | Re-run its console recipes on the Code tab; the debug hook renders without a merged PR |
| `baseline/COWORK_HEADER_ICON_ANCHORS.md` | Cowork device icon in the claude.ai chat header (`fix_cowork_device_icon_web.nim`): the title-row indicator testids, the device store and the upstream popover, all remote claude.ai code, and the `[cdb-cowork-icon]` warning keys | Re-run its console recipes on a cloud task and a local task; also re-check the `__cdbNavigation` / `__cdbCoworkVmProbe` captures in `add_feature_extra_settings.nim` |
| `baseline/CUSTOM_MODELS_ANCHORS.md` | Custom models: the build-time anchors of `add_feature_custom_models.nim` (sub-patches B, C, D, E, F and C's transport-shape asserts), and the run-time assumptions no build can check - the claude.ai bootstrap and `model_selector_state` APIs, and Claude Code CLI internals (`ANTHROPIC_UNIX_SOCKET`, the first-party request shape, the `claude-<id>`/`[1m]` ids and the context window rule, Remote Control's base URL check, threads, the web-search sub-request, `diagnostics.previous_message_id`) | Re-grep the local shapes listed there; after a CLI or claude.ai change, read `logs/custom-models.log` and the `[custom-models]` lines that file maps to the anchor that moved |
| `baseline/QUICK_WRITE_SETTINGS_ANCHORS.md` | Quick write on Wayland: the run-time anchors of the settings mark on upstream's Settings > Desktop app page (remote claude.ai code) and the `[cdb-quick-write-ui]` warning keys, plus the build-time anchors of `fix_quick_write_wayland.nim`: the init, Settings and rollout gates, the clipboard uses, the HUD window factory, the native method set and upstream's own Wayland route (GNOME, KDE); and what the choice between the two versions copies from upstream: how it names the desktop and its list of GNOME versions (46 to 50) | Re-run the recipes in that file on Settings > Desktop app; `node scripts/tests/linux/test-quick-write-settings-icon.mjs` and `node scripts/tests/linux/test-quick-write-adapter.mjs`; a moved build-time anchor fails `fix_quick_write_wayland` (shapes in its header); after a claude.ai change, read the `[cdb-quick-write-ui]` lines in `claude.ai-web.log` |
| `js/quick_write_hud_host.js` + `hostedWindow()` in `js/quick_write_wayland.js` | The Quick write bar on GNOME runs in a second process of the app: it stands in for upstream's HUD `BrowserWindow` with only the members that class uses, serves the page scheme `claude-ui-generated`, hides the key names on cards by the class names `.foot > .cap` and `.taps`, tells a card that asks something by the page's `render` message, and hooks the head of `launcher.js` (package.json `main`). A new member or scheme is a bar that never opens on GNOME, on a green build | The recipes under "The bar's own process" in `baseline/QUICK_WRITE_SETTINGS_ANCHORS.md`; `node scripts/tests/linux/test-quick-write-adapter.mjs` ([9b] and [R] drive upstream's real class against it); a moved launcher head fails `fix_quick_write_hud_host` |
| `hold.rs` in `patrickjaja/kwin-portal-bridge`, `patrickjaja/wlroots-bridge` (`src/quick_write/`) and `patrickjaja/x11-bridge` (`src/hold_watch/`) | One file in three repositories: what counts as a Quick write hold, and the key names that `js/quick_write_wayland.js` and `js/custom_shortcuts_main.js` send. No build compares the copies, so a change in one is a key that works on one desktop only | `sha256sum` of the three must be equal; change all three together. The names: `HOLD_MODS` and `HOLD_NAMED` in `js/custom_shortcuts_main.js`, `HoldKey` in `hold.rs` |
| `baseline/JIRA_TRACKER_ANCHORS.md` | Jira tracker: the build-time anchors of `add_feature_jira_tracker.nim` (sub-patch B `getClaudeCodeSessionManager`, sub-patch C `onNativeViewAttached`), the session-start facts the send flow relies on (worktree from `startSession`, the unattended rule, `getSessionRoute`), and the run-time claude.ai sidebar anchors with the `[cdb-jira]` warning keys | Re-run the census in that file on the new extract; `fnm exec --using=24 -- node scripts/tests/community/test-jira-tracker-patch.mjs`; after a claude.ai change, read the `[cdb-jira] anchor:` lines in `claude-patches.log` |
| `baseline/SIDEBAR_SESSIONS_ANCHORS.md` | Sessions sidebar row: the claude.ai sessions route (`/epitaxy/sessions`), the TanStack router reached through the sidebar's React fiber, the Search/More/New row labels and the `[cdb-sidebar-sessions]` warning keys | Re-run the route greps and the router console check in that file; `node scripts/tests/community/test-sidebar-sessions.mjs`; after a claude.ai change, read the `[cdb-sidebar-sessions]` lines in `claude.ai-web.log` |
| `baseline/SYSTEM_INFO_ANCHORS.md` | System info section: the side panel's `[data-rail-card]` wrappers (Changes = `pullRequests`), the section header to clone, the Environment folder row and the `[cdb-system-info]` warning keys | Re-run the console check in that file on a local Code session; `node scripts/tests/community/test-system-info.mjs`; after a claude.ai change, read the `[cdb-system-info]` lines in `claude.ai-web.log` |
| `baseline/CHAT_FEATURES_ANCHORS.md` | Shared chat page helper (all remote claude.ai code; live v20.3155.2, code v20.10192.0): reply rows and their streaming marks, the Read aloud controls, composer, voice call and dictation marks, panes, upstream's row API and jump flag, the chat tree request, and the `[cdb-chat-kit]` warning keys | Re-run its console recipes; `node scripts/tests/core/test-chat-page-kit.mjs`; after a claude.ai change, read the `[cdb-chat-kit]` lines in `claude.ai-web.log` and the `[chat-kit]` lines in `claude-patches.log` |
| `baseline/AUTO_READ_ANCHORS.md` | Read replies aloud (live v20.3155.2, code v20.10192.0): the turn's `status` / `end` / `stopReason` props, the response status announcer, the stop buttons and the `[cdb-auto-read]` warning keys | Re-run its console recipes and live probes; `node scripts/tests/community/test-auto-read-aloud.mjs` and `node scripts/tests/community/test-auto-read-rules.mjs`; after a claude.ai change, read the `[cdb-auto-read]` lines in `claude.ai-web.log` |
| `baseline/CHAT_EXPORT_ANCHORS.md` | Export chat (live v20.3155.2, code v20.10192.0): the two chat title menus (the live header is in no build), the share and delete items, `data-conv-id`, upstream's menu key handling and the `[cdb-chat-export]` warning keys | Re-run its console recipe and live probe list; `node scripts/tests/community/test-chat-export.mjs` with a fresh extract: its section R runs our entry in upstream's real title-menu code from `tmp/ion-dist`, and release CI has no extract, so those checks run only locally, in `/update` and in the automated update after a red build (without an extract the harness passes with fewer checks); after a claude.ai change, read the `[cdb-chat-export]` lines in `claude.ai-web.log` |
| `baseline/PREFS_PRESETS_ANCHORS.md` | Instruction presets (live v20.3155.2, code v20.10192.0): the `conversation-preferences` field and its autosave rule, the settings row anchors, `/api/account_profile` including Cowork's instructions, and the `[cdb-prefs-presets]` warning keys | Run its live probes (the writing ones only with consent); `node scripts/tests/community/test-prefs-presets.mjs`; after a claude.ai change, read the `[cdb-prefs-presets]` lines in `claude.ai-web.log` |
| `baseline/MODEL_FAVORITES_ANCHORS.md` | Model favorites: the claude.ai model selector (`[data-cds="ModelSelector"]`) and the React props around it (`catalog`, `state`, `onStateChange`, `onBeforeStateChange`, `effortToggle`), the empty pick handlers a session has until its model menu was opened, `skipEffortDefaultWrite` / `defaultWritten`, the `savedModel` props that tell the composer from forms, the Code routes, and the `[cdb-model-favorites]` warning keys | `node scripts/tests/community/test-model-favorites.mjs` with a fresh `tmp/ion-dist` (its last section finds the shapes by structure); on a miss re-run the recipes in that file; after a claude.ai change, run its console check on the start page and in a session and read the `[cdb-model-favorites]` lines in `claude.ai-web.log` |
| `baseline/CUSTOM_SHORTCUTS_ANCHORS.md` | Custom Shortcuts: runtime `claude.ai` DOM & React fiber selectors (`assistant-message`, `action-bar-read-aloud`, `MessageActions[data-deferred]`, `Use voice mode`, `qR` / `xR` fibers, `ER` 350 ms mistap guard, `[data-keyboard-shortcut-input]`) and `[cdb-shortcuts]` warning keys; for the Quick write key rows upstream's preference names `sableOtterDictateHold` / `sableOtterTalkHold` / `sableOtterCardHold` / `sableOtterEnabled` and its list of key names | Check `[cdb-shortcuts]` lines in `claude-patches.log`; re-run the console checks in that file and `node scripts/tests/community/test-custom-shortcuts.mjs` |
| `.github/workflows/auto-update.yml` + `.github/claude/auto-update.settings.json` | The pinned Claude Code CLI version, the model id, the headless flags and env variables the run relies on, the container's package list for the live check, and the `CLAUDE_TOKEN_CI` expiry (`claude setup-token`, valid about a year, set 2026-12-10; an auth failure is reported on the tracking issue). The bridge pushes use seven SSH deploy keys with write access, one per Computer Use repository, stored as secrets `BRIDGE_KEY_<NAME>` of this repository (e.g. `BRIDGE_KEY_KWIN_PORTAL_BRIDGE`); a deploy key never expires, revoke one in that repository's Settings -> Deploy keys (a missing key only skips that repository) | `gh workflow run auto-update.yml -f version=$(cat .upstream-version) -f mode=smoke` after changing any of them |
| `js/waveform_canvas_page.js` + `js/waveform_canvas_main.js` | Dictation waveform on native Wayland (#408): the fix targets REMOTE claude.ai code (bundled copy: the waveform chunk in `ion-dist`), so Anthropic can change it without a desktop release; release CI has no extract, so only a local `/update` or the automated update after a red build runs the pin | `node scripts/tests/linux/test-waveform-canvas-wayland.mjs` with a fresh extract: [4] fails with a removal-audit message when the waveform chunk no longer pairs `transferControlToOffscreen` with a main-thread `willReadFrequently` 2d context. By hand (checked on v20.3155.1, must print exactly one file, the waveform chunk): `grep -lF 'X11).*Chrome' tmp/ion-dist/assets/v1/*.js \| xargs grep -l transferControlToOffscreen \| xargs grep -lE 'getContext\(.2d.,\{willReadFrequently:[!t]'`. On a failure check the live claude.ai copy too, then `git rm` the patch, both JS files and the harness and lower both count pins |
| `js/popout_frames_page.js` + `js/popout_frames_main.js` | Pop-out menus on native Wayland (#280): claude.ai, REMOTE code, ships its own `requestAnimationFrame` wrapper that borrows frames from a pop-out, on Linux only while that pop-out has the keyboard focus (v20.3155.1), so ours is still needed for a visible but unfocused one; a second short-lived wrapper around touch taps replaces `requestAnimationFrame` but not `cancelAnimationFrame`. Anthropic can change both without a desktop release; release CI has no extract, so only a local `/update` or the automated update after a red build runs the pin | `node scripts/tests/linux/test-popout-menus-wayland.mjs` with a fresh extract: its last sections cut both upstream functions from `ion-dist` by shape and fail when a shape changes; at run time the `[popout-frames]` lines in `claude-patches.log`, expected `frame fallback installed in <origin> at navigation (ok)`. If upstream covers a visible but unfocused pop-out on Linux, start the removal audit. By hand (checked on v20.3155.1, must print exactly one file, the chunk with the wrapper): `grep -lF 'window.requestAnimationFrame=' tmp/ion-dist/assets/v1/*.js \| xargs grep -lE '\.hidden:[A-Za-z0-9_$]+\.hasFocus\(\)'` |
| `baseline/ION.md` | ion-dist SPA bundle stats, patched patterns, config key schema | ion-dist audit (`/update` skill) |
| `baseline/PLATFORM_GATE_BASELINE.md` | darwin/win32 conditional counts, gate classifications (PATCHED/NATIVE/STUB/PORTABLE) | Platform gate re-audit (`/update` skill) |
| `CHANGELOG.md` | Version-specific notes | **One entry per day**, newest first; informative and short, not a debug log |
| `.upstream-version` | The version patches & docs were last validated against | Bumped automatically by the release job; bump manually only when handling a version fully by hand |

**Rule of thumb:** if a doc references a specific minified name, it will be wrong after the next upstream release. Use `[\w$]+` wildcards in patches; in docs, always note the version the names apply to.

**Reading `CHANGELOG.md`:** it is large and newest-first. Read only the head (`offset: 1, limit: 60`) unless you need a past release's notes.

## CI-managed files (do NOT edit manually)

- **README.md install command version numbers** (`.deb`, `.rpm`, `.AppImage` filenames) are rewritten by the `release` job in `.github/workflows/build-and-release.yml` via `sed`. Manual edits cause merge conflicts with the CI commit.

## Update workflow

Upstream bumps are handled automatically: `version-check.yml` (2-hourly) detects a new version, opens a tracking issue, and dispatches `build-and-release.yml` in release mode. The strictness rules make that run the arbiter. **Green:** packages published (incl. the signed pacman repo db), README versions + Nix hash + `.upstream-version` committed, tracking issue closed. **Red:** a comment lands on the tracking issue and the run dispatches `auto-update.yml` once per version (loop guard: branch `auto-update/v<version>` exists). That workflow runs `/update <version>` headless (skill section "Unattended mode (CI)") in a read-only container, re-runs the gates itself (`.github/scripts/auto-update-verify.sh`), and its `publish` job (the only one with a write token, never runs Claude) pushes `auto-update/v<version>` and opens a DRAFT pull request: verification table, the session's report, an "After merge" list. The maintainer marks it ready, merges, and `auto-update-release.yml` dispatches the release for that version; the green release run bumps `.upstream-version` and closes the issue. The session never commits `.github/workflows/` changes (the Actions token cannot push them; they appear in its report as a diff). The run also clones the seven Computer Use repositories (list: `.github/auto-update-bridges.txt`) and the session may commit there when an upstream change calls for it; the `publish` job pushes those commits straight to each repository's `main` (crates first, plain push, only when that repository's `bridge-<name>` gate is green, no commit touches `.github/`, its `main` has not moved, every git dependency in its `Cargo.toml` files is a shared crate pinned by a full rev, and that rev is on GitHub), lists them in the PR body and the issue comment, and never pushes them from a rehearsal. Pushed bridge commits ship with the next release whether or not the PR is merged. Opening the PR needs the repo setting "Allow GitHub Actions to create and approve pull requests"; while it is off, the tracking issue gets a compare link instead. Start it by hand with `gh workflow run auto-update.yml -f version=<version>` (`-f mode=smoke` checks toolchain, token, and that the session can commit in a bridge clone). A manual `build-and-release.yml` run always builds and publishes: for a version that is already released it needs `-f force_rebuild=true`, which publishes the next package release; without it `check-version` refuses the run (step "Refuse to overwrite an existing release"), because it would rebuild package release 1 over the existing release. Never dispatch it as a test; `gh workflow run weekly-install-test.yml` exercises the shared install job without publishing. Running `/update <version>` locally stays the fallback.

A green build proves the patches *applied*, not that runtime behavior is correct (a wildcard regex can match a wrong site after a re-minify, and remote claude.ai code can change without a desktop release). Spot-check a real install after notable bumps.

## Profile system (multi-instance)

The launcher (`scripts/claude-desktop-launcher.sh`) resolves `CLAUDE_PROFILE` from `--profile=NAME`, the env var, or its own basename (`claude-desktop-NAME`), then exports it so child processes inherit it. Default profile = unset = no suffix; a named profile suffixes everything with `-<name>`.

| Resource | Mechanism | Where to look in code |
|----------|-----------|----------------------|
| Electron userData | `--user-data-dir` flag in launcher | All `app.getPath("userData")` consumers auto-redirect |
| Claude Code config | `CLAUDE_CONFIG_DIR` env exported by launcher | Honored by `@anthropic-ai/claude-code` CLI |
| Quick Entry socket | `process.env.CLAUDE_PROFILE` read in JS | `patches/core/fix_quick_entry_cli_toggle.nim` |
| systemd scope | `${profile_suffix}` in launcher | `claude-desktop-launcher.sh` |
| Per-profile Electron binary | hardlink -> reflink -> copy fallback, refreshed from `CLAUDE_ELECTRON` when set (Nix) | `~/.local/lib/claude-desktop/<APP_ID>-<name>`. The window identity comes from `fix_profile_app_identity.nim`: WM_CLASS / Wayland app_id is `com.anthropic.Claude-<name>` when that profile's `.desktop` exists, else the shared `com.anthropic.Claude`; `fix_profile_window_title.nim` puts the profile name in the title |
| SSO callback routing | marker file written by JS hook on `shell.openExternal`; launcher reads it to dispatch an incoming `claude://` URL | `patches/core/fix_profile_url_routing.nim` (writer) + launcher URL-handler block (reader) |

**Rule when adding a patch:** if it writes to a fixed user-level path, prefer `app.getPath("userData")` (auto-isolates) over `os.homedir()+"/.config/Claude"`. If it opens a Unix socket or pipe owned by the Electron process itself, append `process.env.CLAUDE_PROFILE` to the path like `fix_quick_entry_cli_toggle.nim` does. If the socket belongs to a shared user-level daemon, do NOT suffix it - clients across all profiles connect to the same listener. If the patch spawns a long-lived child process that holds state, make sure it gets `CLAUDE_PROFILE` and `CLAUDE_CONFIG_DIR` (`child_process.spawn` inherits `process.env` by default - verify, don't assume).

## Logs

Runtime logs are in `~/.config/Claude/logs/`. When 3P mode is active (an `inferenceProvider` set, e.g. in `/etc/claude-desktop/managed-settings.json`, or `3P mode active` in `main.log`), use `~/.config/Claude-3p/` instead; named profiles add `-<profile>`. When in doubt, read the running process's `--user-data-dir` (`pgrep -af claude`).

- `claude-patches.log` - OUR patch diagnostics (`[claude-cu]`, `[quick-entry]`, `[CustomThemes]`, ...), 2 MiB rotation to `.old`, also mirrored to fd 2.
- `custom-models.log` - custom models, written by the forwarder in the main process: one line per routed or refused Messages request, then the usage the provider reported for it - prompt-cache read and write included (never the key); `CDB_CUSTOM_MODELS_DEBUG=1` adds the requests left alone.
- `main.log` (Electron main), `claude.ai-web.log` (web content), `cowork_vm_node.log` (Cowork VM), `mcp.log` + `mcp-server-*.log`.

**Do NOT rely on `console.log` in main-process patch code** - the official `.deb` build discards console/`process.stdout` writes. Use `globalThis.__cdbDiag(...)` (defined in `js/cu_mode_preamble.js`), or `(globalThis.__cdbDiag||console.log)(...)` in patches that must not depend on the CU patch. `__cdbDiag` only exists once upstream's `ready` handler runs, so a line logged at module load must be queued until then (see the log helper in `js/window_controls_main.js`). The Cowork/Dispatch debug recipe (audit.jsonl, dispatch log greps) is the `/debug` skill.

## Feature flags

[baseline/CLAUDE_FEATURE_FLAGS.md](baseline/CLAUDE_FEATURE_FLAGS.md) is the reference: flag catalog, the 3-layer override architecture, GrowthBook IDs, and how `enable_local_agent_mode.nim` bypasses the production gate. Function names in it are version-specific.

## File structure

```
patches/           # Nim patch sources (.nim) + Makefile, compiled to native binaries (ls patches/*/*.nim)
patches/linux/     #   Linux compatibility - always on, not user-configurable (41)
patches/community/ #   Opt-in features, each with a switch in Settings -> Extra -> Community (31)
patches/core/      #   Always-on infrastructure: Extra settings pages, theme engine, GrowthBook overrides, multi-profile, shared tool lookup (13)
js/                # Shared JS snippets embedded by Nim patches via staticRead ("../../js/..." from a patch)
scripts/           # Build, validation, and launcher scripts
scripts/tests/     # Feature test harnesses, grouped like patches/ (run: scripts/run-feature-tests.sh)
packaging/         # Per-format packaging: apt, debian, rpm, appimage, nix, pacman, arch (PKGBUILD.template + .install)
docs/              # Per-feature deep-dives, the patch catalog (patches.md), troubleshooting.md, command-line.md
baseline/          # Version-sensitive reference docs re-validated each release
.claude/skills/    # Optional Claude Code skills for this repo (/update, /debug, /linux, ...)
```

Each patch has a `# @patch-target:` and `# @patch-type: nim` header. The orchestrator (`scripts/apply_patches.py`) discovers them recursively across the three subdirectories and applies them in **basename order** (the directory only classifies a patch, it does not order it). It pins the total in `EXPECTED_PATCH_COUNT` and fails loud when discovery finds a different number - bump the constant in the same commit that adds or removes a patch.

## Test VMs

```
# Ubuntu VM
vboxmanage startvm "Ubuntu"
# Ubuntu 25.04, GNOME 48 Wayland, autologin. Credentials: osboxes / osboxes.org (sudo without password).
# SSH with the host key: ssh -o BatchMode=yes -p 2222 osboxes@localhost
# A command that needs the graphical session takes its environment from gnome-shell:
#   ssh -p 2222 osboxes@localhost 'P=$(pgrep -u osboxes -x gnome-shell | head -1); export $(tr "\0" "\n" </proc/$P/environ | grep -E "^(DBUS_SESSION_BUS_ADDRESS|XDG_RUNTIME_DIR|WAYLAND_DISPLAY|XDG_SESSION_TYPE|XDG_CURRENT_DESKTOP)="); <cmd>'
# Real key events (make and break codes separately): vboxmanage controlvm "Ubuntu" keyboardputscancode <codes>
# Guest control still works when sshd is down:
#   vboxmanage guestcontrol "Ubuntu" run --exe /bin/bash --username osboxes --password "osboxes.org" --wait-stdout --wait-stderr -- -c "<cmd>"

# Fedora 43 KDE VM (RPM testing)
vboxmanage startvm "Fedora43-KDE"
# SSH: ssh -p 2223 localhost
# Shared folder: /tmp/fedora-test -> auto-mounted in guest
# Install RPM: sudo dnf install /media/sf_shared/claude-desktop-extra-*.x86_64.rpm

# Bazzite live VM (KDE Plasma 6.7.5 Wayland, boots the live ISO straight into Plasma, no install)
vboxmanage startvm "Bazzite-live" --type gui      # ISO: ~/Downloads/bazzite-stable-live-amd64.iso, 8 GB RAM, EFI
# Credentials: liveuser / live - the live session forgets EVERYTHING on reboot (password, sshd, /tmp, layout),
# so after each boot open Konsole via keyboard (Alt+F4 closes the welcome window, Alt+F2, type konsole, Enter) and type:
#   echo liveuser:live | sudo chpasswd; echo 'liveuser ALL=(ALL) NOPASSWD: ALL' | sudo tee /etc/sudoers.d/liveuser; sudo systemctl start sshd
# The sudoers line is load-bearing: Bazzite's login MOTD runs sudo, and once liveuser has a password every
# new graphical session blocks on that prompt (black screen). Relogin without reboot (e.g. for a new keyboard
# layout): kill the old session FIRST, or its KWin keeps the DRM output and the new session's screen stays frozen:
#   pkill -x kwin_wayland; pkill -x plasmashell; sleep 2; sudo systemctl restart plasmalogin   (autologin returns in ~50 s)
# Never take a live VirtualBox snapshot of this VM: an aborted one left the console frozen.
# SSH: sshpass -p live ssh -p 2224 liveuser@localhost
# Keyboard layout: kwriteconfig6 --file kxkbrc --group Layout --key Use true; ... --key LayoutList de, then relogin
# (KWin ignores the reloadConfig signal here; a new session reads kxkbrc at start).
# /tmp is a 3.9 GB tmpfs, home has 1.5 GB: put AppImages and extracted trees under /tmp.
# The screen auto-locks and a locked screen means the app never gets focus, so it never registers the hotkey:
#   kwriteconfig6 --file kscreenlockerrc --group Daemon --key Autolock false; echo live | sudo -S loginctl unlock-sessions
# Launch GUI apps with plasmashell's environment (see the Fedora VM notes in the /test-native skill), never a hand-picked env.
# Claude for testing: copy a build tree (an extracted AppImage, or the release AppImage itself) to /tmp over scp,
# then run it from a Konsole inside the session (Konsole has the session env). An EXTRACTED tree must be started as
# `APPIMAGE=/tmp/<tree>/AppRun /tmp/<tree>/AppRun`: without APPIMAGE the launcher skips the .desktop integration, and
# xdg-desktop-portal 1.22 then refuses GlobalShortcuts sessions ("An app id is required") - no KDE dialog, no hotkey.

# Three installed Wayland VMs for the newest desktops (autologin, no lock screen, sudo without password)
#   Test-GNOME50  Ubuntu 26.04 (deb)  GNOME Shell 50.1        ssh -p 2226 test@localhost
#   Test-GNOME51  Fedora 45 (rpm)     GNOME Shell 51.2        ssh -p 2227 test@localhost
#   Test-KDE68    Fedora 45 (rpm)     KDE Plasma / KWin 6.8.4 ssh -p 2228 test@localhost
vboxmanage startvm Test-KDE68 --type headless      # graphical session after 20-30 s
# Credentials: test / test (the host key is authorized). Run ONE VM at a time on this host (6 GB RAM each).
# Stop: ssh -p 2228 test@localhost sudo systemctl poweroff   Reset (VM off): vboxmanage snapshot Test-KDE68 restorecurrent   (snapshot `clean`)
# Session environment: from gnome-shell or plasmashell as for "Ubuntu" above. gnome-shell has no display variables here, add:
#   export $(systemctl --user show-environment | grep -E '^(WAYLAND_DISPLAY|DISPLAY|XAUTHORITY)=')
# New login without a reboot: sudo systemctl restart gdm3 (GNOME50) / gdm (GNOME51). On KDE a restart of plasmalogin alone
# leaves the old KWin and a frozen screen:
#   sudo systemd-run --unit=relog --collect sh -c 'systemctl stop plasmalogin; loginctl terminate-user test; sleep 3; systemctl start plasmalogin'
# Trap: VirtualBox's default SATA settings damaged guest disks on this host. Create every new VM with
#   vboxmanage storagectl <vm> --name SATA --add sata --hostiocache on
# and check an older VM that behaves oddly for this first (dpkg --verify, btrfs scrub).

# Gentoo in Docker (OpenRC, no systemd, glibc 2.43): image cdb-rig-gentoo:openrc-20261229 (5.4 GB), made from gentoo/stage3
# with the hossie ebuild (USE=cowork), Electron's libraries, Xvfb and the user `tester`.
docker run --rm -it --shm-size=1g cdb-rig-gentoo:openrc-20261229 bash
# Start the app as tester: dbus-run-session -- xvfb-run -a claude-desktop --user-data-dir=/tmp/ud
#   Docker blocks Chromium's sandbox: set CLAUDE_DISABLE_SANDBOX=1 (in the container only). Set XDG_RUNTIME_DIR for tester.
# Rebuild from nothing (about 10 minutes): docker run -d --name cdb-gentoo --shm-size=1g gentoo/stage3:latest sleep infinity
#   then inside: emerge-webrsync; getuto; EMERGE_DEFAULT_OPTS="--getbinpkg --usepkg" in /etc/portage/make.conf (the official
#   binary host is preconfigured in /etc/portage/binrepos.conf/gentoo.conf); the README's Gentoo commands without --ask.
#   Script: .agent/rigs/gentoo-docker/src/install-test.sh (gitignored, on the dev laptop)
# Trap: a bare stage3 has none of Electron's libraries: 22 unresolved sonames after the README path. That is the ebuild's
#   dependency list, not ours.
```
