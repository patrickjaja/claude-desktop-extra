#!/usr/bin/env node
/*
 * test-theme-inherit-reload.mjs - main-process tests for the theme engine's three
 * config-side features (patches/core/add_feature_custom_themes.nim, GitHub issue #242):
 *
 *   - "extends" inheritance: a child theme lays its tokens over a base theme per mode
 *     and inherits the base's spinner/font/metadata; chains, aliases, cycles, depth
 *     limit and a missing base all degrade loudly instead of breaking the theme.
 *   - themes.d/: one theme per file next to the config, below both config files in
 *     precedence, parse errors per file.
 *   - reload() + the directory watcher: the file on disk is re-read and re-applied to
 *     every live window without persisting; identical output is a no-op; our own
 *     writes do not bounce; "themeWatch": false switches the watcher off.
 *   - a config file that is there but cannot be read or parsed is never written by a save,
 *     and a reload keeps the current theme. A syntax error is reported by its place in the
 *     file, never with the text around it.
 *   - start-up lines (config read, active theme, unknown theme, broken file, migration) reach
 *     claude-patches.log although its sink only exists after "ready".
 *   - the integrated titlebar's caption-button overlay: recolored to the theme's chrome
 *     color and --text-200 on every push, following mode flips and live switches; stock,
 *     a transparent window and native/bare titlebars (no overlay) are left as they were.
 *
 * The engine really runs (electron shimmed, fake windows recording insertCSS /
 * executeJavaScript). The watcher checks use real inotify with short real waits: the
 * debounce is 300 ms, so every wait is well above that and well below anything flaky.
 * Bundled data (mario's tokens and spinner) is read back from the registry itself, so
 * re-authoring a palette does not move these assertions.
 *
 * Usage: node scripts/tests/core/test-theme-inherit-reload.mjs   (exit 3 = SKIP, 1 = FAIL)
 */
import {
  chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync,
} from "node:fs";
import fs from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  buildInjectedModule, installEngine, mkWc, pushedSpec, settle, reporter, runSuite, readJson,
} from "../lib/theme-engine-harness.mjs";
import { startupLogChecks } from "../lib/startup-log.mjs";

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const DEBOUNCE_SETTLE = 700; // engine debounce is 300 ms
const V = (bg) => ({ "--bg-000": bg, "--accent-brand": "0 100% 50%" });
const SPIN = { viewBox: "0 0 10 10", animation: "spin", paths: [{ d: "M1 1 L9 9 Z" }] };

/** Write a config the way an external tool does: tmp file + rename (the case that kills file-level watches). */
function writeCfg(userData, obj, name = "claude-desktop-extra.jsonc") {
  const p = join(userData, name);
  writeFileSync(p + ".ext-tmp", JSON.stringify(obj, null, 2));
  renameSync(p + ".ext-tmp", p);
}
function attach(appEvents) {
  const wc = mkWc();
  appEvents["web-contents-created"]({}, wc);
  wc.fire("dom-ready");
  return wc;
}
const reloadLines = (diag) => diag.filter((m) => m.indexOf("[CustomThemes] reload (file watch") === 0);
const tokenRe = (k, v) => new RegExp(k.replace(/-/g, "\\-") + ":" + v.replace(/[%.]/g, "\\$&") + " !important");

await runSuite(async () => {
  const r = reporter("Theme engine (extends / themes.d / reload / watcher)");

  // ------------------------------------------------------------------ [1] extends
  r.section("[1] extends: a partial dark override on a built-in keeps the rest of the base");
  {
    const CONFIG = {
      activeTheme: "", themeWatch: false,
      themes: {
        "my-mario": { extends: "mario", dark: { "--accent-brand": "200 80% 60%" } },
        "base-a": { name: "Base A", category: "harness", chatFont: "serif", light: V("0 0% 99%"), dark: V("0 0% 1%"), spinner: SPIN },
        "child-a": { extends: "base-a", dark: { "--bg-000": "0 0% 2%" } },
        "child-font": { extends: "base-a", name: "Child Font", chatFont: "monospace", spinner: null },
        "child-flat": { extends: "base-a", "--accent-brand": "120 50% 50%" },
        "child-alias": { extends: "nordic", dark: { "--accent-brand": "1 2% 3%" } },
        "child-missing": { extends: "does-not-exist", dark: V("0 0% 7%") },
        "bare": { extends: "mario" },
      },
    };
    const { themes: T, appEvents, diag } = installEngine({ config: CONFIG });
    const by = {};
    T.list().forEach((e) => (by[e.name] = e));
    const mario = by["mario"], mm = by["my-mario"];
    r.ok(T.version === 3 && typeof T.reload === "function" && typeof T.setOverlay === "function" && typeof T.overlays === "function" && typeof T.themesDir === "string",
       "registry is version 3 with reload(), setOverlay(), overlays() and themesDir", JSON.stringify({ v: T.version, td: T.themesDir }));
    r.ok(mm && mm.dark["--accent-brand"] === "200 80% 60%", "child's dark override wins");
    r.ok(mm && mm.dark["--bg-000"] === mario.dark["--bg-000"] && mm.dark["--text-000"] === mario.dark["--text-000"],
       "the base's other dark tokens survive", mm && mm.dark["--bg-000"]);
    r.ok(mm && JSON.stringify(mm.light) === JSON.stringify(mario.light), "light mode is inherited untouched");
    r.ok(mm && !mm.category && mm.source === "custom", "category not inherited (lands under Your themes), source stays custom",
       mm && JSON.stringify({ c: mm.category, s: mm.source }));
    r.ok(mario.dark["--accent-brand"] !== "200 80% 60%", "the built-in itself is not mutated");
    r.ok(by["bare"] && JSON.stringify(by["bare"].dark) === JSON.stringify(mario.dark),
       "a theme that is ONLY extends is a complete theme");

    const wc = attach(appEvents);
    const ap = T.apply("my-mario");
    await settle();
    r.ok(ap.ok === true, "apply('my-mario') builds", JSON.stringify(ap));
    r.ok(wc.css.length === 1 && tokenRe("--accent-brand", "200 80% 60%").test(wc.sheet()),
       "the sheet carries the override");
    r.ok(tokenRe("--bg-000", mario.dark["--bg-000"]).test(wc.sheet()), "and the base's bg token");
    const marioSpec = pushedSpec(wc);
    r.ok(marioSpec && marioSpec.paths && marioSpec.paths.length > 0, "mario's spinner is pushed for the child");

    r.ok(by["child-a"].displayName === "Child A" && !by["child-a"].category,
       "name and category are not inherited (user theme stays under Your themes)",
       JSON.stringify({ d: by["child-a"].displayName, c: by["child-a"].category }));
    r.ok(by["child-a"].dark["--bg-000"] === "0 0% 2%" && by["child-a"].dark["--accent-brand"] === "0 100% 50%" &&
         by["child-a"].light["--bg-000"] === "0 0% 99%", "dual-variant child merges per mode");
    r.ok(T.apply("child-a").ok === true, "apply('child-a') ok");
    await settle();
    r.ok(JSON.stringify(pushedSpec(wc)) === JSON.stringify(SPIN), "spinner inherited from a user base");
    r.ok(/font-family:serif!important/.test(wc.sheet()), "chatFont inherited from the base");
    r.ok(T.apply("child-font").ok === true, "apply('child-font') ok");
    await settle();
    r.ok(/font-family:monospace!important/.test(wc.sheet()) && !/font-family:serif/.test(wc.sheet()),
       "the child's own chatFont wins over the base's");
    r.ok(by["child-font"].displayName === "Child Font", "the child's own name wins");
    r.ok(by["child-flat"].light["--accent-brand"] === "120 50% 50%" && by["child-flat"].dark["--accent-brand"] === "120 50% 50%" &&
         by["child-flat"].dark["--bg-000"] === "0 0% 1%", "a legacy flat child merges into both modes");
    r.ok(by["child-alias"] && by["child-alias"].dark["--accent-brand"] === "1 2% 3%" &&
         by["child-alias"].light["--bg-000"] === by["nord"].light["--bg-000"],
       "extends resolves aliases (nordic -> nord)");
    r.ok(by["child-missing"] && by["child-missing"].dark["--bg-000"] === "0 0% 7%" && by["child-missing"].light["--bg-000"] === "0 0% 7%",
       "a missing base degrades to 'no base' (dark reused for light)");
    r.ok(diag.some((m) => /extends unknown theme 'does-not-exist'/.test(m)), "and is logged",
       diag.filter((m) => /does-not-exist/.test(m))[0]);
  }

  // ------------------------------------------------------------ [2] chain + guards
  r.section("[2] extends: chains, cycle guard, depth limit");
  {
    const themes = {
      "root": { light: { "--bg-000": "0 0% 90%", "--bg-100": "0 0% 91%", "--bg-200": "0 0% 92%" }, dark: { "--bg-000": "0 0% 10%", "--bg-100": "0 0% 11%", "--bg-200": "0 0% 12%" }, spinner: SPIN },
      "mid": { extends: "root", dark: { "--bg-100": "0 0% 21%" } },
      "leaf": { extends: "mid", dark: { "--bg-200": "0 0% 32%" } },
      "cyc-a": { extends: "cyc-b", dark: { "--bg-000": "0 0% 41%" } },
      "cyc-b": { extends: "cyc-a", dark: { "--bg-100": "0 0% 42%" } },
      "self": { extends: "self", dark: V("0 0% 5%") },
    };
    // A chain of 12 on top of root: only the nearest 8 bases may contribute.
    let prev = "root";
    for (let i = 0; i < 12; i++) {
      themes["deep-" + i] = { extends: prev, dark: { ["--deep-" + i]: "1 1% 1%" } };
      prev = "deep-" + i;
    }
    const { themes: T, diag } = installEngine({ config: { activeTheme: "", themeWatch: false, themes } });
    const by = {};
    T.list().forEach((e) => (by[e.name] = e));
    r.ok(by["leaf"].dark["--bg-000"] === "0 0% 10%" && by["leaf"].dark["--bg-100"] === "0 0% 21%" && by["leaf"].dark["--bg-200"] === "0 0% 32%",
       "three-level chain: nearest definition wins per token", JSON.stringify(by["leaf"].dark));
    r.ok(by["leaf"].light["--bg-000"] === "0 0% 90%", "light mode flows through the chain");
    r.ok(T.apply("leaf").ok === true, "apply('leaf') ok");
    r.ok(by["cyc-a"] && by["cyc-a"].dark["--bg-000"] === "0 0% 41%" && by["cyc-a"].dark["--bg-100"] === "0 0% 42%",
       "a two-theme cycle still yields both themes' own tokens", JSON.stringify(by["cyc-a"] && by["cyc-a"].dark));
    r.ok(by["self"] && by["self"].dark["--bg-000"] === "0 0% 5%", "self-extends is a valid theme");
    r.ok(diag.some((m) => /cycle/.test(m)), "cycles are logged", diag.filter((m) => /cycle/.test(m))[0]);
    r.ok(T.apply("cyc-a").ok === true && T.apply("self").ok === true, "cyclic themes apply without throwing");
    const top = by["deep-11"];
    r.ok(top && top.dark["--deep-11"] === "1 1% 1%" && top.dark["--deep-4"] === "1 1% 1%",
       "depth: the 8 nearest bases contribute");
    r.ok(top && top.dark["--deep-3"] === "1 1% 1%" && top.dark["--deep-2"] === undefined && top.dark["--bg-000"] === undefined,
       "depth: the 9th base and beyond are cut off", JSON.stringify(top && Object.keys(top.dark)));
    r.ok(diag.some((m) => /chain deeper than 8/.test(m)), "the depth cut is logged");
  }

  // ------------------------------------------------------------------ [3] themes.d
  r.section("[3] themes.d/: one theme per file, wrapper form, precedence, bad files");
  {
    const files = {
      "themes.d/matugen.json": JSON.stringify({ dark: V("0 0% 13%"), light: V("0 0% 93%") }),
      "themes.d/pack.jsonc": '{\n  // two themes in one wrapper file\n  "themes": {\n    "pack-one": {"dark": {"--bg-000": "0 0% 14%"}, "light": {"--bg-000": "0 0% 94%"},},\n    "pack-two": {"extends": "matugen", "dark": {"--accent-brand": "10 10% 10%"}},\n  },\n}\n',
      "themes.d/shadowed.json": JSON.stringify({ dark: V("0 0% 15%") }),
      "themes.d/shadowed-json.json": JSON.stringify({ dark: V("0 0% 16%") }),
      "themes.d/nord.json": JSON.stringify({ dark: V("0 0% 17%") }),
      "themes.d/broken.json": "{ this is not json",
      "themes.d/notes.txt": "ignored",
      "themes.d/list.json": "[1,2,3]",
      "claude-desktop-extra.json": JSON.stringify({ themes: { "shadowed": { dark: V("0 0% 25%") }, "shadowed-json": { dark: V("0 0% 26%") } } }),
    };
    const config = { activeTheme: "matugen", themeWatch: false, themes: { "shadowed": { dark: V("0 0% 35%") } } };
    const { themes: T, appEvents, diag, userData } = installEngine({ config, files });
    const by = {};
    T.list().forEach((e) => (by[e.name] = e));
    r.ok(T.themesDir === join(userData, "themes.d"), "registry exposes themesDir", T.themesDir);
    r.ok(by["matugen"] && by["matugen"].source === "custom" && by["matugen"].dark["--bg-000"] === "0 0% 13%",
       "a bare theme object file is a theme named after the file stem");
    r.ok(by["pack-one"] && by["pack-one"].dark["--bg-000"] === "0 0% 14%", "a {themes:{...}} wrapper file contributes its inner names");
    r.ok(!by["pack"], "the wrapper file's stem is not itself a theme");
    r.ok(by["pack-two"] && by["pack-two"].dark["--bg-000"] === "0 0% 13%" && by["pack-two"].dark["--accent-brand"] === "10 10% 10%",
       "a themes.d theme can extend another themes.d theme");
    r.ok(by["shadowed"].dark["--bg-000"] === "0 0% 35%", ".jsonc theme beats .json and themes.d for the same name");
    r.ok(by["shadowed-json"].dark["--bg-000"] === "0 0% 26%", ".json theme beats themes.d for the same name");
    r.ok(by["nord"].source === "custom" && by["nord"].dark["--bg-000"] === "0 0% 17%", "themes.d beats a built-in of the same name");
    r.ok(!by["notes"] && !by["list"] && !by["broken"], "non-json, array and unparsable files add no theme");
    r.ok(diag.some((m) => /Error parsing .*broken\.json/.test(m)), "the parse error is logged per file",
       diag.filter((m) => /broken/.test(m))[0]);
    r.ok(diag.some((m) => /list\.json: not a theme object/.test(m)), "a non-object file is logged");
    const wc = attach(appEvents);
    await settle();
    r.ok(T.active() === "matugen" && wc.css.length === 1 && tokenRe("--bg-000", "0 0% 13%").test(wc.sheet()),
       "a themes.d theme can be the startup activeTheme");
  }

  // -------------------------------------------------------------------- [4] reload
  r.section("[4] reload(): no-op when nothing changed, re-applies when the file changed, never persists");
  {
    const cfgOf = (active, extra) => Object.assign({
      activeTheme: active, themeWatch: false,
      themes: {
        "harness-a": { light: V("0 0% 100%"), dark: V("0 0% 4%"), spinner: SPIN },
        "harness-b": { light: V("0 0% 98%"), dark: V("0 0% 6%") },
      },
    }, extra || {});
    const { themes: T, appEvents, diag, userData } = installEngine({ config: cfgOf("harness-a") });
    const wc = attach(appEvents);
    await settle();
    r.ok(wc.css.length === 1 && T.active() === "harness-a", "startup applied harness-a");

    let res = T.reload("test: untouched");
    await settle();
    r.ok(res.ok === true && res.changed === false && res.name === "harness-a", "unchanged file -> changed:false", JSON.stringify(res));
    r.ok(wc.css.length === 1 && wc.removedKeys.length === 0, "and no window was touched");

    writeCfg(userData, cfgOf("harness-b"));
    const before = readFileSync(join(userData, "claude-desktop-extra.jsonc"), "utf8");
    res = T.reload("test: switched");
    await settle();
    r.ok(res.ok === true && res.changed === true && res.name === "harness-b" && res.windows === 1,
       "new activeTheme on disk -> changed:true, windows:1", JSON.stringify(res));
    r.ok(wc.css.length === 2 && wc.removedKeys.length === 1 && tokenRe("--bg-000", "0 0% 6%").test(wc.sheet()),
       "the window got the new sheet");
    r.ok(pushedSpec(wc) === null && T.active() === "harness-b", "spinner re-pushed (null for a spinner-less theme), active() follows");
    r.ok(readFileSync(join(userData, "claude-desktop-extra.jsonc"), "utf8") === before, "reload did not write the config back");
    r.ok(diag.some((m) => /reload \(test: switched\): applied 'harness-b' to 1 window\(s\)/.test(m)), "reload logs the switch");

    // Same name, a token edited in place: still a change.
    const edited = cfgOf("harness-b");
    edited.themes["harness-b"].dark["--bg-000"] = "0 0% 66%";
    writeCfg(userData, edited);
    res = T.reload("test: token edit");
    await settle();
    r.ok(res.ok === true && res.changed === true && tokenRe("--bg-000", "0 0% 66%").test(wc.sheet()),
       "editing the active theme's tokens in place re-applies", JSON.stringify(res));

    writeCfg(userData, cfgOf("no-such-theme"));
    res = T.reload("test: unknown");
    r.ok(res.ok === false && /no-such-theme/.test(res.error), "unknown activeTheme -> {ok:false,error}", JSON.stringify(res));
    r.ok(T.active() === "harness-b" && wc.css.length === 3, "and the previous theme stays applied");

    writeCfg(userData, cfgOf(""));
    res = T.reload("test: revert");
    await settle();
    r.ok(res.ok === true && res.changed === true && res.name === null && T.active() === null, "empty activeTheme -> stock, not persisted",
       JSON.stringify(res));
    r.ok(wc.removedKeys.length === 3 && wc.css.length === 3, "the sheet was removed and nothing inserted");
    res = T.reload("test: still stock");
    r.ok(res.ok === true && res.changed === false && res.name === null, "stock twice is a no-op", JSON.stringify(res));
  }

  // -------------------------------------------------------------------- [5] watcher
  r.section("[5] watcher: external tmp+rename writes re-theme live, debounced, self-writes ignored");
  {
    const cfgOf = (active) => ({
      activeTheme: active,
      themes: {
        "harness-a": { light: V("0 0% 100%"), dark: V("0 0% 4%") },
        "harness-b": { light: V("0 0% 98%"), dark: V("0 0% 6%") },
        "harness-c": { light: V("0 0% 97%"), dark: V("0 0% 8%") },
      },
    });
    const { themes: T, appEvents, diag, userData } = installEngine({ config: cfgOf("harness-a") });
    r.ok(diag.some((m) => m === "[CustomThemes] watching " + userData + " for config changes (themeWatch)"),
       "startup logs the watched directory");
    const wc = attach(appEvents);
    await settle();

    writeCfg(userData, cfgOf("harness-b"));
    await wait(DEBOUNCE_SETTLE);
    r.ok(T.active() === "harness-b" && tokenRe("--bg-000", "0 0% 6%").test(wc.sheet()),
       "an external tmp+rename write of the .jsonc re-themes the live window", T.active());
    r.ok(reloadLines(diag).length === 1 && /file watch: claude-desktop-extra\.jsonc/.test(reloadLines(diag)[0]),
       "exactly one reload, attributed to the file", JSON.stringify(reloadLines(diag)));

    // Debounce: three writes inside the window collapse into one reload.
    writeCfg(userData, cfgOf("harness-a"));
    await wait(50);
    writeCfg(userData, cfgOf("harness-b"));
    await wait(50);
    writeCfg(userData, cfgOf("harness-c"));
    await wait(DEBOUNCE_SETTLE);
    r.ok(T.active() === "harness-c", "the last write wins", T.active());
    r.ok(reloadLines(diag).length === 2, "three rapid writes -> one more reload, not three", JSON.stringify(reloadLines(diag).length));
    const cssBefore = wc.css.length;

    // The legacy .json file is watched too. Its theme is not active yet, so the first
    // write must reload into an identical state (no window touched); activating it
    // through the .jsonc then proves the .json theme really arrived.
    const pre = reloadLines(diag).length, cssPre = wc.css.length;
    writeCfg(userData, { themes: { "harness-c": { dark: V("0 0% 55%") }, "json-only": { dark: V("0 0% 77%") } } }, "claude-desktop-extra.json");
    await wait(DEBOUNCE_SETTLE);
    r.ok(reloadLines(diag).length === pre && wc.css.length === cssPre,
       "a .json write that changes nothing visible is a silent no-op reload", String(reloadLines(diag).length - pre));
    r.ok(T.list().some((e) => e.name === "json-only"), "but the .json theme is now listed");
    writeCfg(userData, cfgOf("json-only"));
    await wait(DEBOUNCE_SETTLE);
    r.ok(T.active() === "json-only" && tokenRe("--bg-000", "0 0% 77%").test(wc.sheet()),
       "a theme that lives only in .json can be activated", T.active());
    r.ok(!tokenRe("--bg-000", "0 0% 55%").test(wc.sheet()) && T.list().find((e) => e.name === "harness-c").dark["--bg-000"] === "0 0% 8%",
       ".jsonc's harness-c still shadows the .json one");

    // Self-write guard: apply() persists via __cdb_writeFile; that write must not bounce.
    const pre2 = reloadLines(diag).length, css2 = wc.css.length;
    r.ok(T.apply("harness-b").ok === true, "apply('harness-b') persists");
    await wait(DEBOUNCE_SETTLE);
    r.ok(reloadLines(diag).length === pre2, "our own persist does not trigger a reload", String(reloadLines(diag).length - pre2));
    r.ok(wc.css.length === css2 + 1, "the window was styled exactly once (by apply)", JSON.stringify({ before: css2, after: wc.css.length }));

    // themes.d appearing AFTER startup is watched lazily. First let the 1.5 s self-write
    // window opened by apply() expire, so the external config edit below is not treated
    // as ours.
    await wait(1000);
    const td = join(userData, "themes.d");
    mkdirSync(td);
    writeFileSync(join(td, "late.json"), JSON.stringify({ dark: V("0 0% 21%"), light: V("0 0% 91%") }));
    await wait(DEBOUNCE_SETTLE);
    r.ok(T.list().some((e) => e.name === "late"), "a themes.d/ created after boot is read");
    writeCfg(userData, cfgOf("late"));
    await wait(DEBOUNCE_SETTLE);
    r.ok(T.active() === "late" && tokenRe("--bg-000", "0 0% 21%").test(wc.sheet()), "and its theme can be activated by a config edit", T.active());
    const pre3 = reloadLines(diag).length;
    writeFileSync(join(td, "late.json.tmp"), JSON.stringify({ dark: V("0 0% 22%"), light: V("0 0% 92%") }));
    renameSync(join(td, "late.json.tmp"), join(td, "late.json"));
    await wait(DEBOUNCE_SETTLE);
    r.ok(tokenRe("--bg-000", "0 0% 22%").test(wc.sheet()), "editing the active themes.d file re-themes live (lazy themes.d watcher)");
    r.ok(reloadLines(diag).length === pre3 + 1 && /file watch: themes\.d\/late\.json/.test(reloadLines(diag)[pre3]),
       "attributed to themes.d/late.json", JSON.stringify(reloadLines(diag).slice(pre3)));
    r.ok(cssBefore < wc.css.length, "sanity: sheets were re-inserted over the run");
  }

  // ------------------------------------------------------------- [6] themeWatch:false
  r.section("[6] themeWatch:false disables the watcher; reload() still works on demand");
  {
    const cfgOf = (active) => ({
      activeTheme: active, themeWatch: false,
      themes: { "harness-a": { dark: V("0 0% 4%") }, "harness-b": { dark: V("0 0% 6%") } },
    });
    const { themes: T, appEvents, diag, userData, nativeTheme } = installEngine({ config: cfgOf("harness-a") });
    r.ok(diag.some((m) => m === "[CustomThemes] watcher disabled (themeWatch:false)"), "startup logs the opt-out");
    r.ok(!diag.some((m) => /watching .* for config changes/.test(m)), "and no watching line");
    const wc = attach(appEvents);
    await settle();
    writeCfg(userData, cfgOf("harness-b"));
    await wait(DEBOUNCE_SETTLE);
    r.ok(T.active() === "harness-a" && reloadLines(diag).length === 0, "an external write changes nothing", T.active());
    const res = T.reload("manual");
    await settle();
    r.ok(res.ok === true && res.changed === true && T.active() === "harness-b", "reload() on demand still applies it", JSON.stringify(res));
    r.ok(wc.css.length === 2, "and the window got the sheet");

    // A half-saved / broken main config must not tear the current theme down.
    const jsoncPath = join(userData, "claude-desktop-extra.jsonc");
    const goodJsonc = readFileSync(jsoncPath, "utf8");
    writeFileSync(jsoncPath, '{ "activeTheme": "harness-b", oops');
    let res2 = T.reload("test: broken jsonc");
    r.ok(res2.ok === false && /syntax error/.test(res2.error) && T.active() === "harness-b",
       "broken .jsonc -> reload refuses and keeps the current theme", JSON.stringify(res2));
    writeFileSync(jsoncPath, goodJsonc);
    // ...while a broken themes.d drop-in is skipped and does not block reloads.
    mkdirSync(join(userData, "themes.d"), { recursive: true });
    writeFileSync(join(userData, "themes.d", "zz-broken.json"), "{ nope");
    res2 = T.reload("test: broken themes.d file");
    r.ok(res2.ok === true && res2.changed === false, "broken themes.d file is skipped, reload still ok", JSON.stringify(res2));

    // "hidden": true keeps a theme out of the picker list but it stays resolvable.
    writeFileSync(join(userData, "themes.d", "ov-hidden.json"), JSON.stringify({ hidden: true, dark: V("0 0% 9%") }));
    writeFileSync(join(userData, "themes.d", "harness-a.json"), JSON.stringify({ hidden: true, dark: V("0 0% 5%") }));
    const names = T.list().map((e) => e.name);
    r.ok(!names.includes("ov-hidden"), "hidden themes.d theme is not listed", JSON.stringify(names));
    r.ok(names.includes("harness-a") && !names.includes(undefined), "a visible config theme of the same name still lists once (no holes)", JSON.stringify(names));
    writeCfg(userData, Object.assign(cfgOf("harness-b"), { themeOverlay: "ov-hidden" }));
    res2 = T.reload("test: hidden overlay");
    r.ok(res2.ok === true && res2.overlay === "ov-hidden" && tokenRe("--bg-000", "0 0% 9%").test(wc.sheet()), "hidden theme still works as themeOverlay", JSON.stringify(res2));

    // :root fallback follows the effective app mode (window shell documents have no data-mode).
    r.ok(!/:root:not\(\[data-mode=light\]\)/.test(wc.sheet()), "light mode: no dark :root fallback block");
    nativeTheme.shouldUseDarkColors = true;
    nativeTheme.emit("updated");
    await wait(150);
    r.ok(/:root:not\(\[data-mode=light\]\)\{[^}]*--bg-000:0 0% 9%/.test(wc.sheet()), "dark mode: :root fallback carries the dark variant (with overlay)", wc.sheet().slice(-200));
    r.ok(diag.some((m) => /reload \(nativeTheme dark\): applied/.test(m)), "attributed to nativeTheme", JSON.stringify(diag.filter((m) => /nativeTheme/.test(m))));
    nativeTheme.shouldUseDarkColors = false;
    nativeTheme.emit("updated");
    await wait(150);
    r.ok(!/:root:not\(\[data-mode=light\]\)/.test(wc.sheet()), "back to light: fallback block removed again");

    // The frameless main window's own background follows the theme (upstream paints stock white/gray).
    const shell = mkWc("file:///usr/lib/claude-desktop/resources/app.asar/.vite/renderer/main_window/index.html");
    appEvents["web-contents-created"]({}, shell); shell.fire("dom-ready");
    await settle();
    r.ok(shell.win.bg.slice(-1)[0] === "#171717", "shell window painted with the theme chrome color (overlay --bg-000 0 0% 9% -> #171717)", JSON.stringify(shell.win.bg));
    r.ok(wc.win.bg.length === 0, "content view window is left alone", JSON.stringify(wc.win.bg));
    nativeTheme.shouldUseDarkColors = true;
    nativeTheme.emit("updated");
    await wait(150);
    r.ok(shell.win.bg.length >= 2 && shell.win.bg.slice(-1)[0] === "#171717", "repainted after a nativeTheme flip", JSON.stringify(shell.win.bg));
    T.apply("");
    await settle();
    r.ok(shell.win.bg.slice(-1)[0] === "#151515", "stock revert repaints the stock dark window color", JSON.stringify(shell.win.bg));
    nativeTheme.shouldUseDarkColors = false;
  }

  // ------------------------------------------------------------------ [7] overlay
  r.section("[7] themeOverlay: tokens laid over whatever theme is active; never listed, never persisted");
  {
    const SPIN2 = { viewBox: "0 0 10 10", animation: "bounce", paths: [{ d: "M2 2 L8 8 Z" }] };
    const OV = { light: { "--accent-brand": "301 50% 50%" }, dark: { "--accent-brand": "300 50% 50%", "--bg-000": "300 10% 10%" }, spinner: SPIN2, chatFont: "cursive", name: "Ov" };
    const cfgOf = (active, extra) => Object.assign({ activeTheme: active, themeWatch: false, themes: { "acc": OV } }, extra || {});
    const darkBlock = (sheet) => sheet.slice(sheet.indexOf(".darkTheme,"));
    const lightBlock = (sheet) => sheet.slice(0, sheet.indexOf(".darkTheme,"));
    const { themes: T, appEvents, diag, userData } = installEngine({ config: cfgOf("mario", { themeOverlay: "acc" }) });
    const by = {};
    T.list().forEach((e) => (by[e.name] = e));
    const mario = by["mario"];
    const wc = attach(appEvents);
    await settle();
    r.ok(typeof T.overlay === "function" && T.overlay() === "acc" && T.active() === "mario", "overlay() reports the active overlay",
       JSON.stringify({ o: T.overlay(), a: T.active() }));
    r.ok(wc.css.length === 1 && tokenRe("--accent-brand", "300 50% 50%").test(darkBlock(wc.sheet())) &&
         tokenRe("--accent-brand", "301 50% 50%").test(lightBlock(wc.sheet())), "overlay tokens win per mode");
    r.ok(tokenRe("--bg-000", "300 10% 10%").test(darkBlock(wc.sheet())) && tokenRe("--bg-000", mario.light["--bg-000"]).test(lightBlock(wc.sheet())),
       "a mode the overlay leaves alone keeps the base's token");
    r.ok(tokenRe("--text-000", mario.dark["--text-000"]).test(darkBlock(wc.sheet())), "the base's other tokens survive");
    const spec = pushedSpec(wc);
    r.ok(spec && spec.paths && spec.paths.length > 0 && JSON.stringify(spec) !== JSON.stringify(SPIN2) && spec.paths[0].d !== SPIN2.paths[0].d,
       "the base's spinner is kept, the overlay's ignored", spec && spec.paths[0].d.slice(0, 20));
    r.ok(!/font-family:cursive/.test(wc.sheet()), "the overlay's chatFont is ignored");
    r.ok(diag.some((m) => /Overlay 'acc' merged over 'mario' \(1 light, 2 dark token\(s\)\)/.test(m)), "the merge is logged",
       diag.filter((m) => /Overlay/.test(m)).pop());
    r.ok(by["mario"].dark["--accent-brand"] !== "300 50% 50%" && by["acc"] && by["acc"].source === "custom",
       "list() is untouched: base entries unmodified, the overlay theme listed as an ordinary theme");

    r.ok(T.apply("nord").ok === true, "apply('nord') ok");
    await settle();
    r.ok(T.active() === "nord" && T.overlay() === "acc" && tokenRe("--accent-brand", "300 50% 50%").test(darkBlock(wc.sheet())) &&
         tokenRe("--bg-100", by["nord"].dark["--bg-100"]).test(darkBlock(wc.sheet())), "switching the base keeps the overlay");
    r.ok(!/themeOverlay/.test(readFileSync(join(userData, "claude-desktop-extra.jsonc"), "utf8").replace(/"themeOverlay": "acc"/, "")),
       "persist wrote activeTheme only (the overlay key is untouched, not duplicated)");
    r.ok(/"themeOverlay": "acc"/.test(readFileSync(join(userData, "claude-desktop-extra.jsonc"), "utf8")), "the existing overlay key survived the persist");

    // Overlay from a themes.d file, then edited, then the key removed.
    const td = join(userData, "themes.d");
    mkdirSync(td);
    writeFileSync(join(td, "ov.json"), JSON.stringify({ dark: { "--accent-brand": "40 40% 40%" } }));
    writeCfg(userData, cfgOf("nord", { themeOverlay: "ov" }));
    let res = T.reload("test: themes.d overlay");
    await settle();
    r.ok(res.ok === true && res.changed === true && res.overlay === "ov" && tokenRe("--accent-brand", "40 40% 40%").test(darkBlock(wc.sheet())),
       "an overlay from themes.d applies via reload()", JSON.stringify(res));
    writeFileSync(join(td, "ov.json"), JSON.stringify({ dark: { "--accent-brand": "41 41% 41%" } }));
    res = T.reload("test: overlay edited");
    await settle();
    r.ok(res.ok === true && res.changed === true && tokenRe("--accent-brand", "41 41% 41%").test(darkBlock(wc.sheet())),
       "editing the overlay file -> changed:true", JSON.stringify(res));
    res = T.reload("test: nothing changed");
    r.ok(res.ok === true && res.changed === false && res.overlay === "ov", "no-op reload still reports the overlay", JSON.stringify(res));
    writeCfg(userData, cfgOf("nord"));
    res = T.reload("test: overlay removed");
    await settle();
    r.ok(res.ok === true && res.changed === true && res.overlay === null && T.overlay() === null &&
         tokenRe("--accent-brand", by["nord"].dark["--accent-brand"]).test(darkBlock(wc.sheet())),
       "removing the key -> changed:true, tokens back to the base", JSON.stringify(res));

    // Missing overlay name: logged, base still applied.
    writeCfg(userData, cfgOf("nord", { themeOverlay: "no-such-overlay" }));
    res = T.reload("test: missing overlay");
    r.ok(res.ok === true && res.overlay === null && T.active() === "nord", "a missing overlay theme is skipped, the base stays", JSON.stringify(res));
    r.ok(diag.some((m) => /themeOverlay 'no-such-overlay' is not a user, built-in, or community theme; ignoring the overlay/.test(m)), "and logged");

    // No active theme: the overlay alone applies nothing.
    const e2 = installEngine({ config: cfgOf("", { themeOverlay: "acc" }) });
    const wc2 = attach(e2.appEvents);
    await settle();
    r.ok(e2.themes.active() === null && e2.themes.overlay() === null && wc2.css.length === 0, "no activeTheme + overlay -> stock look, nothing injected",
       JSON.stringify({ css: wc2.css.length }));
  }

  // ------------------------------------------------------- [8] setOverlay / overlays
  r.section("[8] setOverlay() persists themeOverlay comment-preservingly and re-applies; overlays() lists candidates");
  {
    const OV = { light: { "--accent-brand": "301 50% 50%" }, dark: { "--accent-brand": "300 50% 50%" }, name: "Acc" };
    const darkBlock = (sheet) => sheet.slice(sheet.indexOf(".darkTheme,"));
    // Seeded as raw text (not via `config`) so the leading comment is really on disk.
    const SEED = '// leading comment that must survive every persist\n{\n  // "themeOverlay": "commented-out-example",\n  "activeTheme": "nord",\n  "themeWatch": false,\n  "themes": {\n    "acc": ' + JSON.stringify(OV) + ',\n    "vis": {"dark": {"--bg-000": "0 0% 33%"}},\n    "no-tokens": {"name": "No Tokens", "chatFont": "serif", "light": {}, "dark": {}},\n    "ext-child": {"extends": "ov-hidden", "name": "Ext Child"}\n  }\n}\n';
    const files = {
      "claude-desktop-extra.jsonc": SEED,
      "themes.d/ov-hidden.json": JSON.stringify({ hidden: true, dark: { "--accent-brand": "40 40% 40%" } }),
      "themes.d/ov-plain.json": JSON.stringify({ dark: { "--accent-brand": "41 41% 41%" } }),
      "themes.d/zz-meta.json": JSON.stringify({ hidden: true, chatFont: "monospace" }),
    };
    const { themes: T, appEvents, diag, userData } = installEngine({ files });
    const jsoncPath = join(userData, "claude-desktop-extra.jsonc");
    const raw = () => readFileSync(jsoncPath, "utf8");
    const nord = T.list().find((e) => e.name === "nord");
    const wc = attach(appEvents);
    await settle();
    r.ok(T.active() === "nord" && T.overlay() === null && wc.css.length === 1, "startup: nord, no overlay (the commented-out key is not read)");
    r.ok(T.list().every((e) => e.hidden === false), "list() entries carry hidden:false");

    const cands = T.overlays();
    r.ok(Array.isArray(cands) && cands.map((c) => c.name).join(",") === "ov-hidden,acc,ext-child,ov-plain,vis",
       "overlays(): hidden first, then alphabetical; token-less themes excluded", JSON.stringify(cands.map((c) => c.name)));
    r.ok(cands.every((c) => c.source === "custom") && !cands.some((c) => c.name === "mario" || c.name === "nord"),
       "built-ins and community palettes are not candidates");
    r.ok(cands[0].hidden === true && cands[1].hidden === false && cands[1].displayName === "Acc" && cands[2].displayName === "Ext Child",
       "entries carry hidden + displayName", JSON.stringify(cands[1]));
    r.ok(!cands.some((c) => c.name === "zz-meta"), "a hidden theme without tokens is not a candidate either");

    let res = T.setOverlay("ov-hidden");
    await settle();
    r.ok(res.ok === true && res.overlay === "ov-hidden" && res.changed === true && res.saved === "claude-desktop-extra.jsonc",
       "setOverlay('ov-hidden') -> {ok,overlay,changed:true,saved}", JSON.stringify(res));
    r.ok(T.overlay() === "ov-hidden" && tokenRe("--accent-brand", "40 40% 40%").test(darkBlock(wc.sheet())), "state.overlay set, sheet carries the overlay token");
    r.ok(raw().indexOf("// leading comment that must survive every persist") === 0, "the leading comment survived", raw().slice(0, 60));
    r.ok(/"themeOverlay": "ov-hidden"/.test(raw()) && /"themeOverlay": "commented-out-example"/.test(raw()) && /"activeTheme": "nord"/.test(raw()),
       "the key was inserted, the commented-out example and activeTheme untouched", raw());
    r.ok(diag.filter((m) => /Overlay set to 'ov-hidden'/.test(m)).length === 1, "one log line", diag.filter((m) => /Overlay set/.test(m)).join(" | "));
    res = T.setOverlay("ov-hidden");
    r.ok(res.ok === true && res.changed === false && res.overlay === "ov-hidden", "setting the same overlay again -> changed:false", JSON.stringify(res));
    r.ok(raw().split('"themeOverlay"').length === 3, "the key is rewritten in place, never duplicated (1 real + 1 commented)");

    res = T.setOverlay("nordic");
    await settle();
    r.ok(res.ok === true && res.overlay === "nord" && /"themeOverlay": "nord"/.test(raw()), "aliases resolve; the canonical name is persisted", JSON.stringify(res));
    const unchanged = raw();
    res = T.setOverlay("nope");
    r.ok(res.ok === false && /'nope' is not a user, built-in, or community theme/.test(res.error), "setOverlay('nope') -> ok:false", JSON.stringify(res));
    r.ok(raw() === unchanged && T.overlay() === "nord", "and the file and state are untouched");
    res = T.setOverlay("no-tokens");
    r.ok(res.ok === false && /'no-tokens' has neither light\/dark variants nor --token keys/.test(res.error), "a token-less theme is refused", JSON.stringify(res));
    r.ok(raw() === unchanged, "file untouched again");
    res = T.setOverlay(42);
    r.ok(res.ok === false && raw() === unchanged, "a non-string is refused", JSON.stringify(res));

    res = T.setOverlay("acc");
    await settle();
    r.ok(res.ok === true && res.overlay === "acc" && tokenRe("--accent-brand", "300 50% 50%").test(darkBlock(wc.sheet())), "setOverlay('acc') applies", JSON.stringify(res));
    r.ok(T.apply("mario").ok === true, "apply('mario') persists activeTheme...");
    await settle();
    r.ok(/"activeTheme": "mario"/.test(raw()) && /"themeOverlay": "acc"/.test(raw()) && T.overlay() === "acc" && T.active() === "mario",
       "...and leaves themeOverlay intact (state keeps the overlay)", raw());
    r.ok(raw().indexOf("// leading comment") === 0, "comment still there after the activeTheme persist");

    res = T.setOverlay("");
    await settle();
    r.ok(res.ok === true && res.overlay === null && res.changed === true, "setOverlay('') -> overlay:null, changed:true", JSON.stringify(res));
    r.ok(/"themeOverlay": ""/.test(raw()) && T.overlay() === null, "the key becomes \"\", state.overlay null");
    r.ok(!tokenRe("--accent-brand", "300 50% 50%").test(darkBlock(wc.sheet())) && tokenRe("--accent-brand", T.list().find((e) => e.name === "mario").dark["--accent-brand"]).test(darkBlock(wc.sheet())),
       "tokens revert to the base theme");
    res = T.setOverlay(null);
    r.ok(res.ok === true && res.changed === false && res.overlay === null, "setOverlay(null) is the same as '' (no-op now)", JSON.stringify(res));
    r.ok(diag.filter((m) => /Overlay cleared/.test(m)).length === 2, "clearing is logged");
    r.ok(/"activeTheme": "mario"/.test(raw()) && tokenRe("--bg-000", nord.dark["--bg-000"]).test(darkBlock(wc.sheet())) === false, "activeTheme still mario");

    // A config that is only `{}` gets the key inserted after the brace and stays parseable.
    const e2 = installEngine({ files: { "claude-desktop-extra.jsonc": "{}", "themes.d/ov.json": JSON.stringify({ hidden: true, dark: { "--bg-000": "0 0% 9%" } }) } });
    const raw2 = () => readFileSync(join(e2.userData, "claude-desktop-extra.jsonc"), "utf8");
    res = e2.themes.setOverlay("ov");
    r.ok(res.ok === true && res.overlay === "ov" && res.changed === false, "{} file: setOverlay ok (no active theme -> nothing visible changes)", JSON.stringify(res));
    r.ok(/^\{\n  "themeOverlay": "ov",\}$/.test(raw2()), "the key was inserted after the brace", JSON.stringify(raw2()));
    const wc2 = attach(e2.appEvents);
    r.ok(e2.themes.apply("mario").ok === true, "apply('mario') on top parses the trailing-comma file");
    await settle();
    r.ok(e2.themes.overlay() === "ov" && e2.themes.active() === "mario" && tokenRe("--bg-000", "0 0% 9%").test(darkBlock(wc2.sheet())),
       "both keys live in the file and the overlay applies", raw2());

    // No config file at all: the commented template is created with the key inserted.
    const e3 = installEngine({ files: { "themes.d/ov.json": JSON.stringify({ dark: { "--bg-000": "0 0% 9%" } }) } });
    res = e3.themes.setOverlay("ov");
    const raw3 = readFileSync(join(e3.userData, "claude-desktop-extra.jsonc"), "utf8");
    r.ok(res.ok === true && res.saved === "claude-desktop-extra.jsonc" && /"themeOverlay": "ov",/.test(raw3) && /"activeTheme": "",/.test(raw3) && raw3.indexOf("// claude-desktop-extra.jsonc") === 0,
       "no config -> commented template created with themeOverlay + activeTheme \"\"", JSON.stringify(res));
    r.ok(e3.themes.reload("test").ok === true, "and it parses");

    // Only the legacy .json exists: it is the write target.
    const e4 = installEngine({ files: { "claude-desktop-extra.json": JSON.stringify({ activeTheme: "nord", themeWatch: false }), "themes.d/ov.json": JSON.stringify({ dark: { "--bg-000": "0 0% 9%" } }) } });
    res = e4.themes.setOverlay("ov");
    r.ok(res.ok === true && res.saved === "claude-desktop-extra.json" && JSON.parse(readFileSync(join(e4.userData, "claude-desktop-extra.json"), "utf8").replace(/,(\s*[}\]])/g, "$1")).themeOverlay === "ov",
       ".json is the fallback target when no .jsonc exists", JSON.stringify(res));
    r.ok(e4.themes.overlays().length === 1 && e4.themes.overlays()[0].name === "ov" && e4.themes.overlays()[0].hidden === false, "overlays() with a single visible candidate");
  }

  // ------------------------------------------------------------------ [9] titlebar overlay
  r.section("[9] the integrated titlebar's caption-button overlay follows the theme; stock and transparency untouched");
  {
    // Independent HSL triplet -> hex, so the engine's own converter is checked, not reused.
    const hex = (t) => {
      const [h, s, l] = t.match(/[\d.]+/g).map(Number), a = (s / 100) * Math.min(l / 100, 1 - l / 100);
      const f = (n) => { const k = (n + h / 30) % 12; return Math.round(255 * (l / 100 - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))); };
      return "#" + [f(0), f(8), f(4)].map((v) => v.toString(16).padStart(2, "0")).join("");
    };
    const near = (a, b) => !!a && !!b && [1, 3, 5].every((i) => Math.abs(parseInt(a.slice(i, i + 2), 16) - parseInt(b.slice(i, i + 2), 16)) <= 1);
    const G = readJson("js/community_themes.json").gruvboxalt, N = readJson("js/community_themes.json")["nord-aurora"];
    const want = (t, m) => ({ color: t[m]["--claude-background-color"] || hex(t[m]["--bg-100"]), symbolColor: hex(t[m]["--text-200"]) });
    const SHELL = "file:///usr/lib/claude-desktop/resources/app.asar/.vite/renderer/main_window/index.html";
    const UP_DARK = { color: "#151515", symbolColor: "#c2c0b6", height: 36 };
    const shellWith = (appEvents, setup) => {
      const wc = mkWc(SHELL);
      wc.win.ov = [];
      wc.win.setTitleBarOverlay = (o) => { wc.win.ov.push(o); };
      if (setup) setup(wc.win);
      appEvents["web-contents-created"]({}, wc); wc.fire("dom-ready");
      return wc;
    };
    const last = (w) => w.ov[w.ov.length - 1];
    const is = (o, w, h) => !!o && near(o.color, w.color) && near(o.symbolColor, w.symbolColor) && (h === undefined || o.height === h);

    const { themes: T, appEvents, nativeTheme } = installEngine({ config: { activeTheme: "gruvboxalt", themeWatch: false } });
    const sh = shellWith(appEvents);
    const page = mkWc(); page.win.ov = []; page.win.setTitleBarOverlay = (o) => page.win.ov.push(o);
    appEvents["web-contents-created"]({}, page); page.fire("dom-ready");
    await settle();
    r.ok(is(last(sh.win), want(G, "light")), "light: the overlay gets the theme chrome color and --text-200", JSON.stringify(sh.win.ov));
    r.ok(page.win.ov.length === 0, "the claude.ai view's window is not touched", JSON.stringify(page.win.ov));
    nativeTheme.shouldUseDarkColors = true;
    sh.win.setTitleBarOverlay(UP_DARK);
    r.ok(is(last(sh.win), want(G, "dark"), 36), "upstream's own push (stock dark) is recolored, its height kept", JSON.stringify(last(sh.win)));
    nativeTheme.emit("updated");
    await wait(150);
    r.ok(is(last(sh.win), want(G, "dark"), 36), "after a light/dark flip the overlay is repainted for the new mode", JSON.stringify(last(sh.win)));
    r.ok(T.apply("nord-aurora").ok === true, "live theme switch");
    await settle();
    r.ok(is(last(sh.win), want(N, "dark"), 36), "the switch repaints the overlay with the new theme, no restart", JSON.stringify(last(sh.win)));
    T.apply("");
    await settle();
    r.ok(JSON.stringify(last(sh.win)) === JSON.stringify(UP_DARK), "revert to stock re-sends upstream's last overlay unchanged", JSON.stringify(last(sh.win)));
    sh.win.setTitleBarOverlay({ color: "#fcfcfb", symbolColor: "#3d3d3a", height: 40 });
    r.ok(JSON.stringify(last(sh.win)) === JSON.stringify({ color: "#fcfcfb", symbolColor: "#3d3d3a", height: 40 }), "stock: upstream pushes pass through untouched");
    nativeTheme.shouldUseDarkColors = false;

    // No theme at boot: no call of ours at all, the constructor's overlay stands.
    const e2 = installEngine({ config: { activeTheme: "", themeWatch: false } });
    const sh2 = shellWith(e2.appEvents);
    await settle();
    r.ok(sh2.win.ov.length === 0, "no active theme: the overlay is never set by the theme engine", JSON.stringify(sh2.win.ov));

    // Transparent window: window_transparency wrapped setTitleBarOverlay in the constructor (before dom-ready).
    const e3 = installEngine({ config: { activeTheme: "gruvboxalt", themeWatch: false } });
    const sh3 = shellWith(e3.appEvents, (w) => {
      const rec = w.setTitleBarOverlay;
      w.setTitleBarOverlay = (o) => rec(Object.assign({}, o, { color: "#00000000" }));
    });
    await settle();
    sh3.win.setTitleBarOverlay(UP_DARK);
    r.ok(sh3.win.ov.length >= 2 && sh3.win.ov.every((o) => o.color === "#00000000"), "transparency mode keeps the overlay fully transparent", JSON.stringify(sh3.win.ov));

    // Native / bare titlebar: there is no overlay and Electron throws.
    const e4 = installEngine({ config: { activeTheme: "gruvboxalt", themeWatch: false } });
    let threw = 0;
    const sh4 = shellWith(e4.appEvents, (w) => { w.setTitleBarOverlay = () => { threw++; throw new Error("Titlebar overlay is not enabled"); }; });
    await settle();
    r.ok(threw === 1 && near(sh4.win.bg.slice(-1)[0], want(G, "light").color), "no overlay (native/bare): the throw is swallowed, the window background is still painted", JSON.stringify({ threw, bg: sh4.win.bg }));
  }

  // ------------------------------------------------------------------ [10] standalone customCss (no active theme)
  r.section("[10] top-level customCss applies without an active theme (startup, reload, apply(\"\"), array, whitespace)");
  {
    const RULE = ".epitaxy-root .epitaxy-summary-card-control-text { display: none !important; }";
    const SHELL = "file:///usr/lib/claude-desktop/resources/app.asar/.vite/renderer/main_window/index.html";

    // Startup with activeTheme: "" and string customCss (no theme tokens or element overrides).
    const e1 = installEngine({ config: { activeTheme: "", themeWatch: false, customCss: RULE } });
    const wc1 = attach(e1.appEvents);
    const sh1 = mkWc(SHELL);
    sh1.win.ov = [];
    sh1.win.setTitleBarOverlay = (o) => { sh1.win.ov.push(o); };
    e1.appEvents["web-contents-created"]({}, sh1); sh1.fire("dom-ready");
    await settle();
    r.ok(e1.themes.active() === null && wc1.css.length === 1 && wc1.sheet() === RULE,
       "activeTheme \"\" + customCss injects ONLY customCss", JSON.stringify({ active: e1.themes.active(), sheet: wc1.sheet() }));
    r.ok(!/:root,\[data-mode=light\]/.test(wc1.sheet()) && !/\.dframe-sidebar/.test(wc1.sheet()) && !/cdbSpin/.test(wc1.sheet()),
       "no theme tokens, element overrides, or spinner keyframes are injected");
    r.ok(e1.diag.some((m) => m.indexOf("[CustomThemes] customCss appended (") === 0),
       "customCss length is logged");
    r.ok(sh1.win.ov.length === 0, "shell titlebar overlay is untouched without an active theme");

    // Third-party URL must not receive standalone customCss; popout child from claude.ai must receive it.
    const ext = mkWc("https://example.com/docs");
    e1.appEvents["web-contents-created"]({}, ext); ext.fire("dom-ready");
    const pop = mkWc("about:blank", { opener: { parent: null, url: "https://claude.ai/code" } });
    e1.appEvents["web-contents-created"]({}, pop); pop.fire("dom-ready");
    await settle();
    r.ok(ext.css.length === 0, "third-party page does not receive standalone customCss");
    r.ok(pop.css.length === 1 && pop.sheet() === RULE, "pop-out window from claude.ai receives standalone customCss");

    // Startup with activeTheme omitted, array customCss, and JSONC comments.
    const e2 = installEngine({
      files: {
        "claude-desktop-extra.jsonc": '// comment\n{\n  "themeWatch": false,\n  "customCss": [\n    "/* hide edited files */",\n    ".a { display: none !important; }"\n  ]\n}\n',
      },
    });
    const wc2 = attach(e2.appEvents);
    await settle();
    r.ok(e2.themes.active() === null && wc2.css.length === 1 && wc2.sheet() === "/* hide edited files */\n.a { display: none !important; }",
       "activeTheme omitted + array customCss joins lines with newline", JSON.stringify(wc2.sheet()));

    // Whitespace-only / empty customCss is a no-op.
    for (const emptyVal of ["", "   \n\t ", [], ["", "  "]]) {
      const ee = installEngine({ config: { activeTheme: "", themeWatch: false, customCss: emptyVal } });
      const wce = attach(ee.appEvents);
      await settle();
      r.ok(wce.css.length === 0, `whitespace/empty customCss (${JSON.stringify(emptyVal)}) injects nothing`);
    }

    // Live reload(): add -> no-op -> update -> remove.
    const e3 = installEngine({ config: { activeTheme: "", themeWatch: false } });
    const wc3 = attach(e3.appEvents);
    await settle();
    r.ok(wc3.css.length === 0, "reload baseline: stock with no customCss injects nothing");
    writeCfg(e3.userData, { activeTheme: "", themeWatch: false, customCss: RULE });
    const r1 = e3.themes.reload("add customCss");
    await settle();
    r.ok(r1.ok === true && r1.changed === true && wc3.sheet() === RULE,
       "reload() applies newly added customCss without restart", JSON.stringify(r1));
    const r2 = e3.themes.reload("unchanged");
    r.ok(r2.ok === true && r2.changed === false, "reload() with identical customCss is a no-op", JSON.stringify(r2));
    const RULE2 = ".epitaxy-root .epitaxy-summary-card-control-text { opacity: 0.2 !important; }";
    writeCfg(e3.userData, { activeTheme: "", themeWatch: false, customCss: RULE2 });
    const r3 = e3.themes.reload("update customCss");
    await settle();
    r.ok(r3.ok === true && r3.changed === true && wc3.removedKeys.length === 1 && wc3.sheet() === RULE2,
       "reload() swaps old customCss key for updated rule");
    writeCfg(e3.userData, { activeTheme: "", themeWatch: false, customCss: "" });
    const r4 = e3.themes.reload("clear customCss");
    await settle();
    r.ok(r4.ok === true && r4.changed === true && wc3.removedKeys.length === 2 && wc3.css.length === 2,
       "clearing customCss removes the injected sheet and inserts nothing new");

    // Theme switch -> apply("") revert keeps top-level customCss while dropping theme tokens and per-theme customCss.
    const e4 = installEngine({
      config: {
        activeTheme: "mine",
        themeWatch: false,
        customCss: RULE,
        themes: {
          mine: {
            light: { "--bg-000": "0 0% 99%" },
            dark: { "--bg-000": "0 0% 5%" },
            customCss: ".per-theme-only { color: red !important; }",
          },
        },
      },
    });
    const wc4 = attach(e4.appEvents);
    await settle();
    r.ok(wc4.sheet().includes(RULE) && wc4.sheet().includes(".per-theme-only") && wc4.sheet().includes(".dframe-sidebar"),
       "active theme includes both top-level and per-theme customCss plus theme overrides");
    const rev = e4.themes.apply("");
    await settle();
    r.ok(rev.ok === true && e4.themes.active() === null && wc4.sheet() === RULE,
       "apply(\"\") reverts theme tokens and per-theme customCss while keeping top-level customCss", JSON.stringify({ rev, sheet: wc4.sheet() }));

    // Combined with transparentChatComposer and activeTheme: "".
    const e5 = installEngine({ config: { activeTheme: "", themeWatch: false, transparentChatComposer: true, customCss: RULE } });
    const wc5 = attach(e5.appEvents);
    await settle();
    r.ok(wc5.sheet().includes("transcript-bottom-backing-start") && wc5.sheet().endsWith("\n" + RULE),
       "standalone customCss appends cleanly after transparentChatComposer CSS");
  }

  // ------------------------------------------------------------------ untrusted config
  r.section("a config file that cannot be read or parsed is never overwritten");
  {
    const J = JSON.stringify;
    const good = { activeTheme: "mine", themeWatch: false, themes: { mine: { light: V("0 0% 91%"), dark: V("0 0% 9%") } } };
    const text = "// my notes\n" + J(good, null, 2) + "\n";
    // what is on disk, whatever the state of the file: kind, mode and bytes
    const look = (p) => {
      const st = statSync(p);
      if (st.isDirectory()) return "dir " + readdirSync(p);
      const mode = st.mode & 0o777;
      if (mode === 0) chmodSync(p, 0o600);
      const out = mode + " " + readFileSync(p, "utf8");
      if (mode === 0) chmodSync(p, 0);
      return out;
    };
    const asDir = (p) => { rmSync(p); mkdirSync(p); };
    const states = [
      ["unreadable (a directory)", asDir, (p) => "could not read " + p + ", file left unchanged: "],
      ["syntax error", (p) => writeFileSync(p, text.replace("{", "{ oops")),
        (p) => "syntax error in " + p + " at line 2 column 3, file left unchanged"],
    ];
    if (process.getuid() !== 0) states.push(["unreadable (mode 000)", (p) => chmodSync(p, 0), states[0][2]]);
    else r.note("running as root: the mode 000 file is not tested");
    for (const [state, spoil, why] of states) {
      for (const file of ["claude-desktop-extra.jsonc", "claude-desktop-extra.json"]) {
        const tag = state + ", " + file + ": ";
        const e = installEngine({ files: { [file]: text } });
        const p = join(e.userData, file);
        const wc = attach(e.appEvents);
        await settle();
        spoil(p);
        const disk = () => J([readdirSync(e.userData).sort(), look(p)]);
        const was = disk();

        const css = wc.sheet();
        const rl = e.themes.reload("test");
        await settle();
        r.ok(rl.ok === false && /keeping the current theme$/.test(rl.error) && e.themes.active() === "mine" && wc.sheet() === css,
          tag + "reload keeps the current theme and says so", J(rl));

        for (const [what, key, save, prefix] of [
          ["overlay", "themeOverlay", () => e.themes.setOverlay("nord"), "could not save themeOverlay: "],
          ["backdrop", "activeBackdrop", () => e.themes.setBackdrop("off"), "could not save activeBackdrop: "],
          ["apply", "activeTheme", () => e.themes.apply("nord"), "applied to 1 window(s) but could not save: "],
          ["revert", "activeTheme", () => e.themes.apply(""), "reverted 1 window(s) but could not save: "],
        ]) {
          const at = e.diag.length;
          const res = save();
          await settle();
          const reason = why(p);
          r.ok(disk() === was, tag + what + " leaves the config folder byte for byte as it was", disk().slice(0, 200));
          r.ok(res.ok === false && !("saved" in res) && (reason.endsWith("unchanged") ? res.error === prefix + reason
            : res.error.startsWith(prefix + reason) && res.error.length > (prefix + reason).length),
            tag + what + " reports that it was not saved, and why", J(res));
          const lines = e.diag.slice(at).filter((l) => l.startsWith("[CustomThemes] " + key + " not saved: " + reason));
          r.ok(lines.length === 1, tag + what + " logs one line with the file and the error", J(lines));
          if (what === "apply") r.ok(e.themes.active() === "nord", tag + "the theme still applies for this session", e.themes.active());
        }

        // the file is fine again: nothing of the failure sticks
        chmodSync(p, 0o700);
        rmSync(p, { recursive: true });
        writeFileSync(p, text);
        const again = e.themes.reload("test");
        r.ok(again.ok === true && again.changed === true && e.themes.active() === "mine", tag + "restored, a reload applies it", J(again));
        const saved = e.themes.apply("nord");
        r.ok(saved.ok === true && readFileSync(p, "utf8") === text.replace('"mine"', '"nord"'), tag + "restored, a save works", J(saved));
        rmSync(e.userData, { recursive: true, force: true });
      }
    }
    // Only the file that is written counts: a broken .json next to a good .jsonc does not block a save.
    const e = installEngine({ files: { "claude-desktop-extra.jsonc": text, "claude-desktop-extra.json": "{ oops" } });
    const res = e.themes.apply("nord");
    r.ok(res.ok === true && readFileSync(join(e.userData, "claude-desktop-extra.jsonc"), "utf8") === text.replace('"mine"', '"nord"') &&
      readFileSync(join(e.userData, "claude-desktop-extra.json"), "utf8") === "{ oops",
      "a good .jsonc is still saved next to a broken .json, comments kept", J(res));
    const none = installEngine();
    const first = none.themes.apply("nord");
    r.ok(first.ok === true && /"activeTheme": "nord"/.test(readFileSync(join(none.userData, "claude-desktop-extra.jsonc"), "utf8")),
      "with no config file at all the template is still created", J(first));
  }

  // ------------------------------------------------------------------ syntax errors
  r.section("a syntax error is reported by its place, without the file's text");
  {
    const J = JSON.stringify;
    const head = "/* two\n   lines */ {\n  \"list\": [1, 2,],\n  /* x */ ";
    for (const [label, text, where] of [
      // V8 quotes the file here and gives no position
      ["an unquoted value", head + '"apiKey": SECRETMARKER-1,\n  "activeTheme": "nord"\n}\n', ""],
      // and gives a position here, counted without the comments and the trailing comma
      ["a missing comma", head + '"apiKey": "SECRETMARKER-1" "activeTheme": "nord"\n}\n', " at line 4 column 38"],
      ["an unterminated string", head + '"apiKey": "SECRETMARKER-1,\n  "activeTheme": "nord"\n}\n', " at line 4 column 37"],
    ]) {
      const e = installEngine({ files: { "claude-desktop-extra.jsonc": text } });
      const p = join(e.userData, "claude-desktop-extra.jsonc");
      const T = e.themes;
      const results = [T.reload("test"), T.apply("nord"), T.apply(""), T.setOverlay("nord"), T.setBackdrop("off")];
      const said = [...e.diag, ...results.map(J)];
      r.ok(results.every((x) => x.ok === false) && !said.some((l) => /SECRET|MARKER|apiKey|\n/.test(l)),
        label + ": neither a log line nor a result quotes the file", J(said.filter((l) => /SECRET|MARKER|apiKey|\n/.test(l))));
      r.ok(e.diag.filter((l) => l.includes("Error parsing")).every((l) => l === "[CustomThemes] Error parsing " + p + ": syntax error" + where) &&
        e.diag.some((l) => l.includes("Error parsing")), label + ": the log line says where", e.diag.find((l) => l.includes("Error parsing")));
      r.ok(results.slice(1).every((x) => x.error.endsWith("syntax error in " + p + where + ", file left unchanged")),
        label + ": and so do the four failed saves", J(results.slice(1)));
    }

    // How V8 versions word it; the text of the file is the same each time.
    const e = installEngine({ files: { "claude-desktop-extra.jsonc": "// c\n{\n  x\n}\n" } });
    for (const [message, where] of [
      ["Unexpected token x in JSON at position 5", " at line 3 column 3"],
      ["Expected property name or '}' in JSON at position 5 (line 3 column 3)", " at line 3 column 3"],
      ["Unexpected token at line 7 column 9", " at line 7 column 9"],
      ["Bad thing in JSON at position 999", " at line 5 column 1"],
      ["Unexpected end of JSON input", ""],
      ['Unexpected token \'x\', "x at position 5 SECRETMARKER" is not valid JSON', ""],
    ]) {
      const at = e.diag.length, parse = JSON.parse;
      JSON.parse = () => { throw new SyntaxError(message); };
      try { e.themes.reload("test"); } finally { JSON.parse = parse; }
      const lines = e.diag.slice(at).filter((l) => l.includes("Error parsing"));
      r.ok(lines.length === 1 && lines[0].endsWith(".jsonc: syntax error" + where), "worded as: " + message, J(lines));
    }
  }

  // ------------------------------------------------------------------ migration
  r.section("claude-desktop-bin files are taken over: a link stays a link, a copy keeps its mode");
  {
    const e = installEngine({ files: { "claude-desktop-extra.jsonc": "{}" } });
    const old = join(e.userData, "claude-desktop-bin.jsonc"), now = join(e.userData, "claude-desktop-extra.jsonc");
    const store = join(e.userData, "dotfiles"), real = join(store, "claude.jsonc");
    const isLink = (p) => { try { return lstatSync(p).isSymbolicLink(); } catch { return false; } };
    mkdirSync(store);
    writeFileSync(real, '{"activeTheme":"mario"}');
    const migrate = (seed) => {
      rmSync(old, { force: true }); rmSync(now, { force: true });
      seed();
      const at = e.diag.length;
      globalThis.__cdbCfgMigrate();
      return e.diag.slice(at).join("\n");
    };
    for (const [label, to] of [["relative", "dotfiles/claude.jsonc"], ["absolute", real]]) {
      const said = migrate(() => symlinkSync(to, old));
      r.ok(isLink(now) && readlinkSync(now) === to && readFileSync(now, "utf8") === '{"activeTheme":"mario"}' && isLink(old), label + " link: the new name links to the same file", said);
      r.ok(/migrated claude-desktop-bin\.jsonc -> claude-desktop-extra\.jsonc \(a link to the same file\)/.test(said), "... and the log says so", said);
      e.themes.reload("test");
      e.themes.apply("nord");
      r.ok(isLink(now) && /nord/.test(readFileSync(real, "utf8")), "... a theme that is picked is written to the linked file", readFileSync(real, "utf8"));
      writeFileSync(real, '{"activeTheme":"mario"}');
    }
    chmodSync(real, 0o600);
    const link = fs.symlinkSync;
    fs.symlinkSync = () => { throw Object.assign(new Error("no"), { code: "EPERM" }); };
    let said;
    try { said = migrate(() => symlinkSync(real, old)); } finally { fs.symlinkSync = link; }
    r.ok(!isLink(now) && existsSync(now) && readFileSync(now, "utf8") === '{"activeTheme":"mario"}' && (statSync(now).mode & 0o777) === 0o600, "no link can be made: the content is copied with its mode", said);
    r.ok(said.split("\n").length === 1 && /because no link could be made: EPERM\)$/.test(said), "... and one line says why", said);
    said = migrate(() => symlinkSync("dotfiles/gone.jsonc", old));
    r.ok(!isLink(now) && !existsSync(now) && said === "", "a link to nothing: like no old file", said);
    said = migrate(() => { writeFileSync(old, "{}"); symlinkSync("dotfiles/gone.jsonc", now); });
    r.ok(readlinkSync(now) === "dotfiles/gone.jsonc" && !existsSync(join(store, "gone.jsonc")), "a new name that is there already is left alone", said);
    for (const [mode, mask] of [[0o600, 0o022], [0o664, 0o077], [0o644, 0]]) {
      const was = process.umask(mask);
      try { migrate(() => { writeFileSync(old, '{"a":1}'); chmodSync(old, mode); }); } finally { process.umask(was); }
      r.ok(!isLink(now) && readFileSync(now, "utf8") === '{"a":1}' && (statSync(now).mode & 0o777) === mode, "a plain file is copied with mode " + mode.toString(8), (statSync(now).mode & 0o777).toString(8));
    }
    rmSync(e.userData, { recursive: true, force: true });
  }

  // ------------------------------------------------------------------ start-up log
  r.section("start-up log lines reach claude-patches.log once its sink exists");
  {
    const source = readFileSync(buildInjectedModule(), "utf8");
    const base = { themeWatch: false, themes: { "harness-a": { light: V("0 0% 99%"), dark: V("0 0% 3%") } } };
    const line = (n) => "dom-ready hook error: page " + n + ";";
    const NO_FILE = /^\[CustomThemes\] No config file found \(claude-desktop-extra\.json\/\.jsonc\); registry installed/;
    for (const [label, name, text, startup, absent] of [
      ["active theme", "claude-desktop-extra.jsonc", JSON.stringify({ ...base, activeTheme: "harness-a" }),
        [/Reading config: /, /Active theme: harness-a$/, /Loaded custom theme 'harness-a'/]],
      ["unknown theme", "claude-desktop-extra.jsonc", JSON.stringify({ ...base, activeTheme: "nope" }),
        [/Reading config: /, /Active theme: nope$/, /^\[CustomThemes\] THEME NOT FOUND: 'nope'$/, /Valid built-in names: /]],
      ["broken config", "claude-desktop-extra.jsonc", "{ broken",
        [/Reading config: /, /Error parsing .*claude-desktop-extra\.jsonc: /], NO_FILE],
      // a directory of that name fails to read for every user, root included
      ["unreadable config", "claude-desktop-extra.jsonc", null,
        [/Reading config: /, /Error reading .*claude-desktop-extra\.jsonc: EISDIR/], NO_FILE],
      // a broken drop-in theme is not the config file: there is still none
      ["no config file", "themes.d/bad.json", "{ broken",
        [/Reading config: /, /Error parsing .*bad\.json: /, NO_FILE]],
      ["no config file, unreadable theme", "themes.d/bad.json", null,
        [/Reading config: /, /Error reading .*bad\.json: EISDIR/, NO_FILE]],
      ["migrated config", "claude-desktop-bin.jsonc", JSON.stringify({ ...base, activeTheme: "harness-a" }),
        [/migrated claude-desktop-bin\.jsonc -> claude-desktop-extra\.jsonc/, /Reading config: /]],
    ]) {
      const userData = mkdtempSync(join(tmpdir(), "cdb-startlog-"));
      mkdirSync(join(userData, "themes.d"));
      if (text === null) mkdirSync(join(userData, name));
      else writeFileSync(join(userData, name), text);
      let hook;
      await startupLogChecks(r.ok, {
        label, source, startup, absent, line,
        electron: () => {
          // every boot is a first start: the migration target is ours to remove
          if (name !== "claude-desktop-extra.jsonc") rmSync(join(userData, "claude-desktop-extra.jsonc"), { force: true });
          return {
            app: { getPath: () => userData, on: (e, f) => { if (e === "web-contents-created") hook = f; } },
            nativeTheme: { shouldUseDarkColors: false, on() {} }, BrowserWindow: { fromWebContents: () => null },
          };
        },
        // a run-time line that needs no theme: the dom-ready hook reports a failing page
        trigger: (b, n) => {
          b.hook ??= hook;
          const wc = mkWc();
          wc.getURL = () => { throw new Error("page " + n + ";"); };
          b.hook({}, wc);
          wc.fire("dom-ready");
        },
      });
      rmSync(userData, { recursive: true, force: true });
    }
  }

  r.done();
});
