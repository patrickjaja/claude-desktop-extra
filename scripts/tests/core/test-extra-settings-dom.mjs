#!/usr/bin/env node
/*
 * test-extra-settings-dom.mjs - headless-Chromium DOM tests for the "Extra"
 * settings area injected into the remote claude.ai Settings modal
 * (js/extra_settings_page.js, delivered by patches/core/add_feature_extra_settings.nim).
 *
 * The page script cannot be unit-tested against the real SPA - the markup is
 * remote and changes without a desktop release. What CAN be pinned is that the
 * script derives everything from the DOM it is given: our group must be a HEADER
 * and a LIST inserted as SIBLINGS where upstream puts its own, our rows must be
 * clones (upstream classes, upstream icon box, upstream label span), the selected
 * look must be borrowed and given back, and an unfamiliar structure must degrade
 * to valid markup instead of breaking.
 *
 * The fixtures below are built FROM baseline/SETTINGS_NAV_CAPTURE.md - a verbatim
 * capture of the real nav taken from a live v1.24012.9 install. Class strings,
 * the icon-font spans with their private-use ligature characters, the alternating
 * header/list siblings with no group wrapper, the aria-current selection and the
 * list-less organization group are all the real thing. Two extra scenarios are
 * deliberately unlike it, to exercise the two fallback renderings.
 *
 * When upstream changes shape, re-capture the nav, update that baseline file, and
 * refit these fixtures against it - the claude-patches.log "nav shape" line
 * written by the installer says which anchor was lost.
 *
 * No npm dependency: each scenario is a generated HTML file run through
 * `chromium --headless --dump-dom`, and the assertions the page ran are read
 * back out of the dumped DOM.
 *
 * Usage: node scripts/tests/core/test-extra-settings-dom.mjs [--keep] [--chromium PATH]
 */

import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { unescapeHtml } from "../lib/unescape-html.mjs";
import vm from "node:vm";
import { createRequire } from "node:module";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const PAGE_JS = readFileSync(join(ROOT, "js/extra_settings_page.js"), "utf8");
const SC_PAGE_JS = readFileSync(join(ROOT, "js/custom_shortcuts_page.js"), "utf8");
const PAGE_CSS = readFileSync(join(ROOT, "js/extra_settings_page.css"), "utf8");

const argv = process.argv.slice(2);
const KEEP = argv.includes("--keep");
const CHROMIUM = (() => {
  const i = argv.indexOf("--chromium");
  if (i >= 0 && argv[i + 1]) return argv[i + 1];
  for (const c of ["chromium", "chromium-browser", "google-chrome-stable", "google-chrome"]) {
    try {
      const p = execFileSync("/bin/sh", ["-c", "command -v " + c], { encoding: "utf8" }).trim();
      if (p) return p;
    } catch {}
  }
  return null;
})();

// --- fixtures --------------------------------------------------------------
// Everything in this block is verbatim from the capture except the ids, which
// only exist so the driver can address a row.

const ROW_BASE = "flex h-control w-full items-center gap-sm rounded px-sm text-left text-body transition-colors cursor-pointer";
const ROW_OFF = "text-secondary hover:bg-fill-ghost-hover hover:text-primary";
const ROW_ON = "bg-alpha-2 font-medium text-primary";
const HDR_CLS = "px-sm pt-md text-caption text-muted";
const LIST_CLS = "flex flex-col gap-px";
const LABEL_CLS = "min-w-0 flex-1 truncate";
// The icon is an Anthropicons ICON-FONT span: a 1em flex box at font-size 20px
// whose text is a private-use ligature character. NOT an <svg>, NOT an <img>.
const ICON_STYLE = "font-family: var(--font-anthropicons, Anthropicons-Variable); " +
  "font-feature-settings: &quot;liga&quot; 0; font-optical-sizing: auto; line-height: 1; " +
  "width: 1em; height: 1em; display: flex; align-items: center; justify-content: center; " +
  "flex-shrink: 0; user-select: none; font-size: 20px; font-weight: 433.3;";

let pua = 0xe000;
function icon(cls) {
  return `<span data-cds="Icon" class="${cls || "shrink-0 text-secondary"}" aria-hidden="true" ` +
    `style="${ICON_STYLE}">&#x${(pua++).toString(16).toUpperCase()};</span>`;
}

const slug = (s) => s.replace(/\W+/g, "-").toLowerCase();

// `noTestId` reproduces the rows upstream leaves untagged - the whole desktop-only
// group is like that on the live nav, which is why the test ids may locate the nav
// but must never be used to enumerate its rows.
function item(label, opts = {}) {
  const cls = ROW_BASE + " " + (opts.selected ? ROW_ON : ROW_OFF) + (opts.badge ? " opacity-60" : "");
  const cur = opts.selected && opts.attr ? ' aria-current="page"' : "";
  const key = opts.key || slug(label);
  const testid = opts.noTestId ? "" : ` data-testid="${key}-settings"`;
  return `<li${testid}><button type="button" id="row-${key}"${cur} ` +
    `class="${cls}">${icon()}<span class="${LABEL_CLS}">${label}</span></button></li>`;
}

// A group is a header div and a list, as PLAIN SIBLINGS. There is no wrapper
// element around them - that is the fact the injection got wrong.
function group(header, items) {
  return `<div class="${HDR_CLS}">${header}</div>
      <ul class="${LIST_CLS}">${items.join("")}</ul>`;
}

// `nested` is the pane as Anthropic ships it now (captured from a live v2.9939.4
// install): the scrolling body is no longer a direct child of the pane. Between
// them sit a `display: contents` wrapper and a flex column, so a search that only
// looks at the pane's children finds no scroller and hides the WHOLE pane -
// header, close button and solid background included.
//
// `nested === "grid"` is the v19.28495.1 shape (live capture 2026-12-17): the
// dialog is a CSS grid, the header row with the close button is its own grid
// item, and the content pane sits under a `display: contents` wrapper whose box
// measures 0x0 - so the header row looked like the biggest sibling of the nav.
function dialog(navInner, nested) {
  if (nested === "grid" || nested === "deepgrid") {
    const body = `<div id="panebody" class="panebody">upstream settings sections</div>`;
    const col = nested === "deepgrid" ? `<div class="wrapcol"><div class="wrapcol">${body}</div></div>` : `<div class="wrapcol">${body}</div>`;
    return `
<div role="dialog" tabindex="-1" data-cds="Dialog" class="dialog dialog-grid" aria-labelledby="ttl">
  <div class="contents">
    <nav aria-label="Settings" class="navcol grid-nav">
      <h2 id="ttl" class="sr-only">Settings</h2>
      <div class="contents">
        <div class="shrink-0 px-md pt-md"><input type="text" data-settings-search="" role="combobox" placeholder="Search" aria-label="Search settings"></div>
        <div id="navbox" class="navbox">${navInner}</div>
      </div>
    </nav>
    <div id="toprow" class="grid-top"><div>Settings</div><button type="button" id="close-btn">close</button></div>
    <div class="contents"><span style="display: none"></span>
      <div id="pane" class="pane grid-pane">
        <div class="subhead"></div>
        <div class="contents">${col}</div>
      </div>
    </div>
  </div>
</div>`;
  }
  const paneInner = nested
    ? `<div class="panehead"><button type="button" id="close-btn">close</button></div>
    <div class="subhead"></div>
    <div class="contents"><div class="wrapcol"><div id="panebody" class="panebody">upstream settings sections</div></div></div>`
    : `<div class="panehead"><button type="button" id="close-btn">close</button></div>
    <div id="panebody" class="panebody">upstream settings sections</div>`;
  return `
<div role="dialog" tabindex="-1" data-cds="Dialog" class="dialog" aria-labelledby="ttl">
  <nav aria-label="Settings" class="navcol">
    <h2 id="ttl" class="sr-only">Settings</h2>
    <div class="shrink-0 px-md pt-md"><input type="text" data-settings-search="" role="combobox" placeholder="Search" aria-label="Search settings"></div>
    <div id="navbox" class="navbox">${navInner}</div>
  </nav>
  <div id="pane" class="pane">
    ${paneInner}
  </div>
</div>`;
}

// Scenario 1-3: the real shape. `attr` puts aria-current="page" on the selected
// button as the capture does; without it only the class swap is left, which is
// the harder path. `ambiguous` makes a second row deviate from the shared class
// shape, so no selected row can be identified at all.
const FIXTURE_REAL = (attr, ambiguous, nested) => dialog(`
      ${group("Settings", [
        item("General", { selected: true, attr }),
        item("Account", { badge: ambiguous }),
        item("Usage"),
        item("Capabilities"),
        item("Claude Code", { key: "claude-code" }),
        item("Cowork")
      ])}
      ${group("Desktop app", [
        item("General", { key: "desktop-general" }),
        item("Extensions"),
        item("Developer")
      ])}
      ${group("Customize", [item("Skills")])}
      <div class="${HDR_CLS}">Example Org</div>
      <a id="row-org" href="/admin-settings/organization" class="orglink">${icon()}<span class="${LABEL_CLS}">Organization</span>${icon("text-muted")}</a>`, nested);

// Scenario 4: real rows and real lists, but no group header text we know. There
// is nothing to insert next to, so our rows are appended to the LAST list behind
// a divider - and a divider inside a <ul> has to be an <li>.
const FIXTURE_NO_HEADERS = dialog(`
      <ul class="${LIST_CLS}">${[
        item("General", { selected: true, attr: true }),
        item("Account"),
        item("Usage"),
        item("Cowork")
      ].join("")}</ul>
      <ul class="${LIST_CLS}">${[item("Extensions"), item("Developer")].join("")}</ul>`);

// Scenarios 6-7: the very same shape with the interface in Spanish. The nav is a
// remote SPA and it is translated; nothing but the data-testid attributes and the
// nesting survives a language change, so these two fixtures are what proves the
// injection does not depend on English.
//
// The rows that keep an English word do so for a reason: "General" is spelled the
// same in Spanish, and "Cowork", "Claude Code" and "Plugins" are product names the
// SPA leaves untranslated. That is exactly the handful of accidental matches a
// Spanish session reported, and it is why the label path finds a nav of four rows
// there instead of eleven.
//
// `withTestIds` false is the same nav on a build that carries no test ids: the
// label path is then the only way in, and the anchor has to be found by structure.
const FIXTURE_ES = (withTestIds) => {
  const es = (label, opts = {}) => item(label, Object.assign({ noTestId: !withTestIds }, opts));
  return dialog(`
      ${group("Ajustes", [
        es("General", { selected: true, attr: true }),
        es("Cuenta", { key: "account" }),
        es("Uso", { key: "usage" }),
        es("Capacidades", { key: "capabilities" }),
        es("Claude Code", { key: "claude-code" }),
        es("Cowork", { key: "cowork" })
      ])}
      ${group("Aplicación de escritorio", [
        // Upstream tags no row of its desktop-only group, in any language.
        item("General", { key: "desktop-general", noTestId: true }),
        item("Extensiones", { key: "extensions", noTestId: true }),
        item("Desarrollador", { key: "developer", noTestId: true })
      ])}
      ${group("Personalizar", [
        es("Habilidades", { key: "skills" }),
        es("Plugins", { key: "plugins" })
      ])}
      <div class="${HDR_CLS}">Organización de ejemplo</div>
      <a id="row-org" href="/admin-settings/organization" class="orglink">${icon()}<span class="${LABEL_CLS}">Organización</span>${icon("text-muted")}</a>`);
};

// Scenario 5: exotic - one flat list of bare links, no lists, no group headers
// and no icon of any kind. Every degradation at once: a fabricated <div> header
// in the nav container, a label appended as a text node, a link clone made
// focusable by hand, and no glyph.
const FIXTURE_BARE = dialog(`
      <a class="nvi" href="#">General</a>
      <a class="nvi" href="#">Account</a>
      <a class="nvi" href="#">Privacy</a>
      <a class="nvi" href="#">Notifications</a>`);

// --- the in-page test driver ----------------------------------------------

// Runs after the installer. Everything it checks is observable DOM state, so a
// failure names a real regression a user would see.
const DRIVER = String.raw`
var SVGNS = "http://www.w3.org/2000/svg";
var ICON_SEL = '[data-cds="Icon"]';
var LABELS = ["Themes", "Community", "Cowork (Linux)", "Computer Use", "Models", "Custom Shortcuts", "Anthropic", "Deployment"];
// Upstream's nav column is narrow and truncates, so the long names are
// shortened there and carried in a tooltip instead. The panels keep the full
// name in their h1 - asserted in featuresPanel()/modelsPanel()/flagsPanel() below.
var TOOLTIPS = { Community: "Community Features", "Cowork (Linux)": "Cowork on Linux", "Computer Use": "Computer Use on Linux", Models: "Custom models", Anthropic: "Anthropic Features" };

function navbox() { return document.getElementById("navbox"); }

function childByText(text) {
  return Array.from(navbox().children).find(function (n) {
    return (n.textContent || "").trim() === text;
  });
}

function ourItems() {
  return Array.from(document.querySelectorAll(".cdbx-item"));
}

function controlOf(item) {
  return item.classList.contains("cdbx-item-btn") ? item : item.querySelector(".cdbx-item-btn");
}

// The alpha of a computed colour, whatever notation it came back in: rgb() and
// rgba(), or the color(srgb r g b / a) that color-mix() serialises to. Counting
// the components is what keeps rgb()'s blue channel from reading as an alpha.
function alphaOf(color) {
  var inside = /\(([^)]*)\)/.exec(color || "");
  if (!inside) return 1;
  var halves = inside[1].split("/");
  if (halves.length > 1) return parseFloat(halves[1]);
  var nums = inside[1].split(/[,\s]+/).filter(function (t) { return /^[\d.]+%?$/.test(t); });
  return nums.length >= 4 ? parseFloat(nums[3]) : 1;
}

function labelSpans(control) {
  return Array.from(control.querySelectorAll("*")).filter(function (n) {
    return n.namespaceURI !== SVGNS && !n.matches(ICON_SEL) && !n.closest(ICON_SEL);
  });
}

// The Themes panel: the 91 real palettes are grouped, so a built-in like mario
// cannot get lost in the middle of the community ones.

// Headline contract shared by every Extra page: the label sits in .cdbx-sec-t on a
// .cdbx-sec-h (the one selector the accent/sheen style hangs on), and a count
// badge is a separate .cdbx-sec-n span, never the label itself.
function headlineContract(root, what) {
  const heads = Array.from(root.querySelectorAll(".cdbx-sec-h")).filter(function (h) { return h.querySelector(".cdbx-sec-t"); });
  ok(heads.length > 0 && heads.every(function (h) {
    return h.firstElementChild.classList.contains("cdbx-sec-t") &&
      Array.from(h.querySelectorAll(".cdbx-sec-n")).every(function (n) { return !n.classList.contains("cdbx-sec-t") && n.parentElement === h; });
  }), what + ": headlines are .cdbx-sec-h > .cdbx-sec-t (+ separate .cdbx-sec-n badge), " + heads.length + " checked");
}

function sections() {
  const host = document.querySelector(".cdbx-sections");
  const out = [];
  if (!host) return out;
  Array.from(host.children).forEach(function (n) {
    if (n.classList.contains("cdbx-sec-h")) {
      out.push({
        label: n.querySelector(".cdbx-sec-t").textContent,
        count: n.querySelector(".cdbx-sec-n").textContent,
        cards: []
      });
    } else if (n.classList.contains("cdbx-grid") && out.length) {
      out[out.length - 1].cards = Array.from(n.querySelectorAll(".cdbx-cardname"))
        .map(function (c) { return c.textContent; });
    }
  });
  return out;
}

function labels() {
  return sections().map(function (s) { return s.label + ":" + s.count; }).join(" | ");
}

async function type(value) {
  const box = document.querySelector(".cdbx-panel .cdbx-search");
  box.value = value;
  box.dispatchEvent(new Event("input", { bubbles: true }));
  await sleep(30);
}

// Community Features: only our own switches, live except for the two window
// modes, plus the filter bar over them. No STANDING restart notice may appear
// here - Anthropic's flag list has that, in its own panel, asserted below. The
// window modes' bar is conditional and starts hidden, which is asserted as
// such.
async function featuresPanel(featuresItem) {
  featuresItem.click();
  await sleep(120);
  const panel = document.querySelector(".cdbx-panel");
  ok(!!panel, "the Community Features panel is mounted");
  if (!panel) return;
  ok(panel.querySelector(".cdbx-h1").textContent === "Community Features",
     "the heading spells the full name out even though the nav row says Community: " +
     panel.querySelector(".cdbx-h1").textContent);
  // No standing notice: a restart is offered per row, next to the switch that
  // owes it (renderToggleRow's restartOwed slot), never as a bar above the rows
  // that scrolls out of view.
  ok(panel.querySelectorAll(".cdbx-notice").length === 0,
     "no notice in this panel (" + panel.querySelectorAll(".cdbx-notice").length + ")");
  // Every restart row carries the same hidden Restart now; with the fixture's
  // saved settings matching the running app, none of them is up.
  const restartOf = function (row) {
    return Array.prototype.filter.call(row.querySelectorAll(".cdbx-row-aside .cdbx-btn"),
      function (b) { return b.textContent === "Restart now"; })[0] || null;
  };
  const restartUp = function (row) { const b = restartOf(row); return !!b && !b.classList.contains("cdbx-hide"); };
  [
    "open the main window frameless, without window-control buttons or a shadow",
    "use the system window frame instead of this app's integrated titlebar",
    "make the main window transparent",
    "load large Code sessions in full",
    "allow non-Anthropic models from a third-party gateway in the model list"
  ].forEach(function (label) {
    const sw = panel.querySelector('.cdbx-switch[aria-label="' + label + '"]');
    ok(!!sw, "renders the restart row: " + label);
    if (!sw) return;
    const rs = restartOf(sw.closest(".cdbx-row"));
    ok(!!rs && rs.classList.contains("cdbx-hide"), "a hidden Restart now next to the switch: " + label);
  });
  [
    "open the theme gallery with Ctrl+Shift+T"
  ].forEach(function (label) {
    const sw = panel.querySelector('.cdbx-switch[aria-label="' + label + '"]');
    ok(!!sw, "renders the live row: " + label);
    if (sw) ok(!restartOf(sw.closest(".cdbx-row")), "a live row has no Restart now: " + label);
  });
  // The config file row, the same footnote the Themes and Anthropic Features
  // panels carry. It arrives from an async paths() read, so give it a tick.
  await sleep(60);
  const cfgRows = panel.querySelectorAll(".cdbx-pathrow");
  ok(cfgRows.length === 1, "the panel links exactly one config file (" + cfgRows.length + ")");
  if (cfgRows.length === 1) {
    const shown = cfgRows[0].querySelector(".cdbx-pathlink").textContent;
    ok(shown.endsWith("claude-desktop-extra.jsonc"),
       "and it is the .jsonc, like the other two panels: " + shown);
    ok(/win over this page/.test(cfgRows[0].textContent),
       "worded as what that file does to these switches: " + cfgRows[0].textContent);
    ok(cfgRows[0] === panel.lastElementChild,
       "and it sits at the very bottom of the panel, as a footnote");
    const seen = window.__revealCalls.length;
    cfgRows[0].querySelector(".cdbx-pathbtn").click();
    await sleep(40);
    ok(window.__revealCalls[seen] === "config-jsonc:folder",
       "its folder button works: " + window.__revealCalls.join(","));
  }
  ok(!Array.from(panel.querySelectorAll(".cdbx-pathlink"))
      .some(function (a) { return a.textContent.endsWith("claude-desktop-extra.json"); }),
     "the internal .json is not linked here either");

  // All these rows go through the same renderToggleRow contract, so the Files
  // quick open one below stands in for the mechanics and the others are checked for
  // the facts that differ: their title, their default, and their note.
  const qoSel = '.cdbx-switch[aria-label="open files with Ctrl+P from a quick-open box over the Files panel"]';
  const qo = panel.querySelector(qoSel);
  ok(!!qo, "renders the Files quick open switch");
  if (qo) {
    const qoRow = qo.closest(".cdbx-row");
    ok(qoRow.querySelector(".cdbx-id").textContent === "Files quick open", "titled Files quick open");
    ok(qo.getAttribute("aria-checked") === "false", "off by default (opt-in)");
    ok(!qo.disabled, "the switch is enabled when the .jsonc does not lock it");

    qo.click();
    await sleep(60);
    ok(window.__quickOpenCalls.length === 1 && window.__quickOpenCalls[0] === true,
       "clicking it calls quickOpenSet(true) exactly once: " + JSON.stringify(window.__quickOpenCalls));
    ok(qo.getAttribute("aria-checked") === "true", "the switch reflects the write");
  }

  const cmSel = '.cdbx-switch[aria-label="list custom Anthropic-compatible models in the Code model picker"]';
  const cm = panel.querySelector(cmSel);
  ok(!!cm, "renders the Custom models switch");
  if (cm) {
    const cmRow = cm.closest(".cdbx-row");
    ok(cmRow.querySelector(".cdbx-id").textContent === "Custom models", "titled Custom models");
    ok(cm.getAttribute("aria-checked") === "false", "off in the fixture");
    const cmState = cmRow.querySelector(".cdbx-state").textContent;
    ok(cmState === "off - 2 models from 1 provider configured",
       "the state line counts the configured models and providers: " + cmState);

    cm.click();
    await sleep(60);
    ok(window.__customModelsCalls.length === 1 && window.__customModelsCalls[0] === true,
       "clicking it calls customModelsSet(true) exactly once: " + JSON.stringify(window.__customModelsCalls));
    ok(cm.getAttribute("aria-checked") === "true", "the switch reflects the write");
    ok(cmRow.querySelector(".cdbx-state").textContent === "on - 2 models from 1 provider",
       "the state line follows the flip: " + cmRow.querySelector(".cdbx-state").textContent);
  }

  // The "Settings > Extra > Models" words are an inline link that opens our Models
  // page in the same dialog; the strings behind the row (search haystack) stay plain.
  {
    const LINK = "Settings > Extra > Models";
    const cur0 = function (it) { return it.getAttribute("aria-current") === "page" || !!it.querySelector('[aria-current="page"]'); };
    const rowOf = function (p) { return p.querySelector(cmSel).closest(".cdbx-row"); };
    const links = function (n) { return Array.prototype.slice.call(n.querySelectorAll(".cdbx-link")); };
    const cmRow = rowOf(panel);
    const noteLinks = links(cmRow.querySelector(".cdbx-note"));
    ok(noteLinks.length === 1 && noteLinks[0].textContent === LINK,
       "Custom models note: exactly one .cdbx-link reading " + LINK + " (" + noteLinks.length + ")");
    ok(noteLinks.length === 1 && /^Adds models from .* set them up in $/.test(
         cmRow.querySelector(".cdbx-note").firstChild.textContent) &&
       /Applies live\.$/.test(cmRow.querySelector(".cdbx-note").textContent) &&
       cmRow.querySelector(".cdbx-note").textContent.indexOf("set them up in " + LINK + ". Applies live.") > 0,
       "the note text reads the same as before");
    ok(noteLinks.length === 1 && (noteLinks[0].tagName === "BUTTON" || noteLinks[0].tagName === "A") &&
       noteLinks[0].tabIndex >= 0, "the link is focusable");
    ok(links(cmRow.querySelector(".cdbx-state")).length === 0, "configured: the state line carries no link");
    const csSwitch = panel.querySelector('.cdbx-switch[aria-label="enable custom keyboard shortcuts"]');
    const csRow = csSwitch && csSwitch.closest(".cdbx-row");
    const otherLinks = links(panel).filter(function (l) {
      return !cmRow.contains(l) && !(csRow && csRow.contains(l));
    });
    ok(otherLinks.length === 0, "no other row grew a link (" + otherLinks.length + ")");
    const sbox = panel.querySelector(".cdbx-search");
    sbox.value = "endpoint"; sbox.dispatchEvent(new Event("input", { bubbles: true }));
    await sleep(30);
    ok(cmRow.closest(".cdbx-list").style.display !== "none", "the filter 'endpoint' still matches the Custom models row");
    sbox.value = ""; sbox.dispatchEvent(new Event("input", { bubbles: true }));
    await sleep(30);

    // The Community Features row agrees with the routing state too.
    for (const [routing, want] of [
      [{ ok: false, reason: "another gateway is configured: ANTHROPIC_BASE_URL points to https://llm.corp.example" },
        "on, but not listed right now - 2 models from 1 provider (another gateway is configured: ANTHROPIC_BASE_URL points to https://llm.corp.example)"],
      [{ ok: false, starting: true, reason: "the local forwarder is starting" }, "on - 2 models from 1 provider (listed once the local forwarder has started)"],
      [{ ok: true, reason: "" }, "on - 2 models from 1 provider"]]) {
      window.__customModelsState = { ok: true, enabled: true, configured: true, lockedByJsonc: false, source: "json", surfaces: ["code"], models: 2,
        providers: [{ id: "deepseek", models: 2, keyOk: true }], routing };
      featuresItem.click();
      await sleep(120);
      const rr = rowOf(document.querySelector(".cdbx-panel"));
      ok(rr.querySelector(".cdbx-state").textContent === want, "Community Features row, routing " + JSON.stringify(routing) + ": " + rr.querySelector(".cdbx-state").textContent);
    }
    window.__customModelsState = { ok: true, enabled: false, configured: false, lockedByJsonc: false, source: "default", surfaces: ["code"], models: 0, providers: [] };
    window.__cmConfig = { ok: true, enabled: false, configured: false, lockedByJsonc: false, source: "default",
      surfaces: ["code"], models: 0, providers: [], paths: {} };
    featuresItem.click();
    await sleep(120);
    const p2 = document.querySelector(".cdbx-panel");
    const r2 = rowOf(p2);
    const sl = links(r2.querySelector(".cdbx-state"));
    ok(sl.length === 1 && sl[0].textContent === LINK && r2.querySelector(".cdbx-state").textContent ===
       "off - no model configured yet (" + LINK + ")",
       "nothing configured: the state line carries the link: " + r2.querySelector(".cdbx-state").textContent);

    const modelsItemEl = ourItems()[4];
    const cmNow = function () { return document.querySelector(cmSel); };
    ok(cur0(ourItems()[1]) && !cur0(modelsItemEl), "before: the Community item holds aria-current=page, Models does not");
    const cmBefore = cmNow().getAttribute("aria-checked"), callsBefore = (window.__customModelsCalls || []).length;
    // Space: opens only via the native click on keyup, so keydown alone must do nothing
    const spaceEv = new KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true });
    links(r2.querySelector(".cdbx-note"))[0].dispatchEvent(spaceEv);
    await sleep(100);
    ok(document.querySelector(".cdbx-panel .cdbx-h1").textContent === "Community Features" &&
       cmNow().getAttribute("aria-checked") === cmBefore && (window.__customModelsCalls || []).length === callsBefore,
       "Space keydown on the link opens nothing and flips nothing");
    // click
    links(r2.querySelector(".cdbx-note"))[0].click();
    await sleep(150);
    let np = document.querySelector(".cdbx-panel");
    ok(!!np && np.querySelector(".cdbx-h1").textContent === "Custom models",
       "clicking the note link opens the Models panel: " + (np && np.querySelector(".cdbx-h1").textContent));
    const cur = function (it) { return it.getAttribute("aria-current") === "page" || !!it.querySelector('[aria-current="page"]'); };
    ok(cur(modelsItemEl) && !cur(ourItems()[1]),
       "and selectOurs moved aria-current=page from the Community item to the Models item");
    ok(cmBefore === "false" && window.__customModelsCalls.length === callsBefore,
       "clicking the note link did not flip the Custom models switch");
    // Enter on the state-line link
    featuresItem.click();
    await sleep(120);
    const r3 = rowOf(document.querySelector(".cdbx-panel"));
    const sl3 = links(r3.querySelector(".cdbx-state"))[0];
    sl3.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    await sleep(150);
    np = document.querySelector(".cdbx-panel");
    ok(!!np && np.querySelector(".cdbx-h1").textContent === "Custom models",
       "pressing Enter on the state-line link opens the Models panel too");
    ok(window.__customModelsCalls.length === callsBefore, "and Enter did not call customModelsSet either");
    featuresItem.click();
    await sleep(120);
    ok(document.querySelector(cmSel).getAttribute("aria-checked") === cmBefore, "the switch is still as it was after both link uses");
    window.__customModelsState = null;
    featuresItem.click();
    await sleep(120);
  }

  const instr = panel.querySelector('#cdbx-code-instructions');
  ok(!!instr, "renders the Code session instructions editor");
  if (instr) {
    const row = instr.closest(".cdbx-row");
    const foldBtn = row.querySelector(".cdbx-fold-btn");
    const foldBody = document.getElementById("cdbx-code-instructions-body");
    const save = Array.from(row.querySelectorAll("button")).find(function (b) { return b.textContent === "Save instructions"; });
    ok(!!foldBtn && !!foldBody && foldBody.hidden === true && foldBtn.getAttribute("aria-expanded") === "false",
       "instructions editor starts collapsed behind its Edit button");
    ok(/off - sessions are Anthropic's \(limit 50000\)/.test(row.textContent), "instructions status is visible while collapsed");
    foldBtn.click();
    ok(foldBody.hidden === false && foldBtn.getAttribute("aria-expanded") === "true", "clicking Edit expands instructions editor");
    ok(instr.value === "" && /off - sessions are Anthropic's/.test(row.textContent), "instructions default empty and say they are off");
    ok(instr.maxLength === 50000 && /\(limit 50000\)/.test(row.textContent), "instructions editor adopts the 50000 limit on load");
    ok(!!row.querySelector('label[for="cdbx-code-instructions"]'), "instructions editor has an accessible label");
    ok(/Empty by default, which leaves sessions as Anthropic ships them/.test(row.textContent), "editor says empty equals upstream");
    instr.value = "Answer in Portuguese.";
    save.click(); save.click();
    await sleep(60);
    ok(window.__instrCalls.length === 1 && window.__instrCalls[0] === "Answer in Portuguese.",
       "instructions save sends the text once");
    ok(/21 characters added to new Code sessions/.test(row.textContent) && /\(limit 50000\)/.test(row.textContent), "saved status reports the size and limit");
    ok(!restartUp(row), "instructions apply without restart");
    instr.value = "bad"; save.click(); await sleep(60);
    ok(/Could not save the instructions/.test(row.textContent) && instr.value === "bad" && !save.disabled,
       "failed save keeps the draft for retry");
    instr.value = ""; save.click(); await sleep(60);
    ok(window.__instrCalls[2] === "" && /off - sessions are Anthropic's/.test(row.textContent), "clearing turns it off");
    foldBtn.click();
    ok(foldBody.hidden === true && foldBtn.getAttribute("aria-expanded") === "false", "clicking Hide collapses instructions editor");
  }

  const author = panel.querySelector('#cdbx-autofix-authors');
  ok(!!author, "renders trusted-author list editor");
  if (author) {
    const row = author.closest(".cdbx-row");
    const foldBtn = row.querySelector(".cdbx-fold-btn");
    const foldBody = document.getElementById("cdbx-autofix-authors-body");
    const save = Array.from(row.querySelectorAll("button")).find(function (b) { return b.textContent === "Save trusted authors"; });
    ok(!!foldBtn && !!foldBody && foldBody.hidden === true && foldBtn.getAttribute("aria-expanded") === "false",
       "trusted-author editor starts collapsed behind its Edit button");
    foldBtn.click();
    ok(foldBody.hidden === false && foldBtn.getAttribute("aria-expanded") === "true", "clicking Edit expands trusted-author editor");
    ok(author.value === "", "additional trust list defaults empty");
    ok(!!row.querySelector('label[for="cdbx-autofix-authors"]'), "editor has an accessible label");
    ok(/^Lets Auto-fix also handle PRs opened by other GitHub users or bots\./.test(row.querySelector(".cdbx-note").textContent) &&
       /only the signed-in gh user counts/.test(row.textContent), "editor explains the scope in plain words");
    author.value = "github.com/my-app[bot]\nghe.example/human";
    save.click(); save.click();
    await sleep(60);
    ok(window.__authorCalls.length === 1 && window.__authorCalls[0].join(" ") === "github.com/my-app[bot] ghe.example/human",
       "list save serializes identities and suppresses duplicate submissions");
    ok(/2 additional trusted author/.test(row.textContent), "saved status reports exact list size");
    ok(!restartUp(row), "list applies without restart");
    author.value = ""; save.click(); await sleep(60);
    ok(window.__authorCalls[1].length === 0, "empty save revokes additional authors");
    author.value = "invalid"; save.click(); await sleep(60);
    ok(/Could not save trusted authors/.test(row.textContent) && author.value === "invalid" && !save.disabled,
       "failed save retains draft and reports error for retry");
    author.value = "";
    foldBtn.click();
    ok(foldBody.hidden === true && foldBtn.getAttribute("aria-expanded") === "false", "clicking Hide collapses trusted-author editor");
  }

  // --- Load large sessions in full: opt-in, NOT live, numbers shown but not edited
  const tlSel = '.cdbx-switch[aria-label="load large Code sessions in full"]';
  const tl = panel.querySelector(tlSel);
  ok(!!tl, "renders the Load large sessions in full switch");
  if (tl) {
    const tlRow = tl.closest(".cdbx-row");
    const tlState = function () { return tlRow.querySelector(".cdbx-state").textContent; };
    const tlNote = tlRow.querySelector(".cdbx-note").textContent;
    ok(tlRow.querySelector(".cdbx-id").textContent === "Load large sessions in full", "titled Load large sessions in full");
    ok(tl.getAttribute("aria-checked") === "false", "off by default (opt-in)");
    ok(!tl.disabled, "enabled when the .jsonc does not lock it");
    ok(tlState() === "off - Anthropic's limits", "the off state says Anthropic's limits apply: " + tlState());
    ok(/^Opens very large sessions in full/.test(tlNote), "the note leads with what it does for the user");
    ok(/off keeps Anthropic's limits/.test(tlNote), "the note promises off leaves Anthropic's limits as shipped");
    ok(/Takes effect after a restart/.test(tlNote), "the note says it needs a restart");
    ok(!/256|192/.test(tlNote), "the visible note carries no byte figures (they are search keywords)");
    ok(tlNote.length < 700, "the note stays within the length range of the other rows (" + tlNote.length + " chars)");
    ok(!tlRow.querySelector("input"), "no number field in the row: the numbers stay in the file");

    tl.click();
    await sleep(60);
    ok((window.__tlCalls || []).length === 1 && window.__tlCalls[0] === true,
       "clicking it calls transcriptLimitsSet(true) exactly once: " + JSON.stringify(window.__tlCalls));
    ok(tl.getAttribute("aria-checked") === "true", "the switch reflects the write");
    ok(tlState() === "on - 256 MiB main, 192 MiB subagents after a restart",
       "switching on while the app runs off says a restart is owed: " + tlState());
    ok(restartUp(tlRow), "and the row offers Restart now next to its switch");
    const tlToast = function () { const t = document.querySelector(".cdbx-toast"); return t ? t.textContent : ""; };
    ok(tlToast() === "Large sessions on - restart Claude Desktop to apply",
       "the toast for a change the running app does not have asks for a restart: " + tlToast());
    tl.click();
    await sleep(60);
    ok(tlState() === "off - Anthropic's limits",
       "switching straight back stops claiming a restart is owed: " + tlState());
    ok(!restartUp(tlRow), "and takes its Restart now away again");
    ok(tlToast() === "Large sessions off - no restart needed",
       "...and so does its toast, from the main side's pendingRestart: " + tlToast());
  }

  // --- Auto-fix notices (ready to merge, comments after merge): opt-in, live, says its cost
  {
    const afSel = '.cdbx-switch[aria-label="Auto-fix notices: ready to merge, comments after merge"]';
    const af = panel.querySelector(afSel);
    ok(!!af, "renders the Auto-fix notices switch");
    if (af) {
      const afRow = af.closest(".cdbx-row");
      const afNote = afRow.querySelector(".cdbx-note").textContent;
      ok(afRow.querySelector(".cdbx-id").textContent === "Auto-fix notices: ready to merge, comments after merge",
         "titled Auto-fix notices: ready to merge, comments after merge");
      ok(afRow.parentElement.parentElement.firstElementChild.textContent === "Pull requests",
         "under the Pull requests subheading");
      ok(af.getAttribute("aria-checked") === "false" && !af.disabled, "off by default (opt-in), not locked");
      ok(/^Tells the Code session when a PR with Auto-fix on is ready to merge/.test(afNote) &&
         /one GitHub read per Auto-fix PR/.test(afNote) && /one model turn per notice/.test(afNote),
         "the note says what it costs: " + afNote);
      ok(/never merges/.test(afNote) && /Applies live/.test(afNote), "the note says it never merges and applies live");
      ok(/new comments after it merges/.test(afNote) && /never merges/.test(afNote),
         "the note covers post-merge comments and that it never merges: " + afNote);
      af.click();
      await sleep(60);
      ok((window.__afmrCalls || []).length === 1 && window.__afmrCalls[0] === true,
         "clicking it calls autoFixMergeReadySet(true) exactly once: " + JSON.stringify(window.__afmrCalls));
      ok(af.getAttribute("aria-checked") === "true", "the switch reflects the write");
      af.click();
      await sleep(60);
      ok(af.getAttribute("aria-checked") === "false", "and flips back");
    }
  }

  // --- Native merged-PR auto-archive grace: presets/custom and validation.
  {
    const preset = panel.querySelector('#cdbx-archive-grace-preset');
    const custom = panel.querySelector('#cdbx-archive-grace-custom');
    ok(!!preset && !!custom, "archive grace renders labeled preset/custom controls");
    if (preset && custom) {
      const row = preset.closest('.cdbx-row');
      const save = row.querySelector('button');
      ok(preset.value === '0' && custom.hidden, "archive delay defaults to native immediate behavior");
      ok(preset.labels.length === 1 && custom.labels.length === 1, "both grace fields have accessible labels");
      ok([...preset.options].map(o => o.value).join(',') === '0,5,15,30,60,custom', "conventional presets and custom are available");
      preset.value = '15'; preset.dispatchEvent(new Event('change')); save.click(); await sleep(60);
      ok(window.__archiveGraceCalls.join(',') === '15', "preset saves minutes once");
      preset.value = 'custom'; preset.dispatchEvent(new Event('change'));
      ok(!custom.hidden && !custom.disabled, "custom field is shown and enabled");
      custom.value = '1.5'; save.click(); await sleep(30);
      ok(window.__archiveGraceCalls.length === 1 && /whole number/.test(row.querySelector('.cdbx-state').textContent), "fractional minutes rejected without IPC");
      custom.value = '10081'; save.click(); await sleep(30);
      ok(window.__archiveGraceCalls.length === 1, "custom bound enforced");
      custom.value = '42'; save.click(); await sleep(60);
      ok(window.__archiveGraceCalls.join(',') === '15,42' && preset.value === 'custom' && custom.value === '42', "custom minutes save and remain visible");
      preset.value = '0'; preset.dispatchEvent(new Event('change')); save.click(); await sleep(60);
      ok(window.__archiveGraceCalls.join(',') === '15,42,0' && custom.hidden, "immediate preset clears delay");
    }
  }

  // --- Code: native dialog with "Allow always" for starting other sessions.
  // Opt-in switch plus a forget button; the page can never add an approval.
  {
    const ssSel = '.cdbx-switch[aria-label="use a native dialog with Allow always for starting other sessions"]';
    const ss = panel.querySelector(ssSel);
    ok(!!ss, "renders the session-start dialog switch");
    if (ss) {
      const ssRow = ss.closest(".cdbx-row");
      const ssNote = ssRow.querySelector(".cdbx-note").textContent;
      ok(ssRow.querySelector(".cdbx-id").textContent === "Native dialog with 'Allow always' for starting other sessions",
         "titled Native dialog with 'Allow always' for starting other sessions");
      ok(ssRow.parentElement.parentElement.firstElementChild.textContent === "Code", "directly under the Code group, not Pull requests");
      ok(ss.getAttribute("aria-checked") === "false" && !ss.disabled, "off by default (opt-in), not locked");
      ok(/^Asks with a system dialog/.test(ssNote) && /Allow always/.test(ssNote) &&
         /Off \(the default\)/.test(ssNote) && /forgets every/.test(ssNote) && /Applies live/.test(ssNote),
         "the note states the dialog, default, switch-off forgets and live: " + ssNote);
      const forget = Array.from(ssRow.querySelectorAll("button")).find(function (b) { return b.textContent === "Forget remembered approvals"; });
      ok(!!forget && !forget.disabled, "two remembered approvals -> an enabled forget button");
      ok(/2 project\/destination approvals remembered/.test(ssRow.textContent), "the row counts scoped approvals, not distinct projects");
      if (forget) {
        forget.click();
        await sleep(60);
        ok(window.__ssForgets === 1 && forget.disabled && /No remembered approvals/.test(ssRow.textContent),
           "forget uses its own bridge call and the row reflects it live");
      }
      ss.click();
      await sleep(60);
      ok(JSON.stringify(window.__ssCalls || []) === "[true]", "clicking calls sessionStartAlwaysAllowSet(true) once: " + JSON.stringify(window.__ssCalls));
      ok(ss.getAttribute("aria-checked") === "true", "the switch reflects the write");
    }
  }

  // --- non-Anthropic gateway models: read at startup, so the same per-row
  // Restart now as every other restart row, shown exactly while the switch and
  // the running app (activeNow) disagree.
  {
    const naSel = '.cdbx-switch[aria-label="allow non-Anthropic models from a third-party gateway in the model list"]';
    const na = panel.querySelector(naSel);
    if (na) {
      const naRow = na.closest(".cdbx-row");
      ok(na.getAttribute("aria-checked") === "false" && !restartUp(naRow), "off, matching the running app, no Restart now");
      na.click();
      await sleep(60);
      ok(na.getAttribute("aria-checked") === "true" && restartUp(naRow),
         "switched on while the app runs off: Restart now next to the switch");
      na.click();
      await sleep(60);
      ok(!restartUp(naRow), "switched straight back: Restart now gone again");
    }
  }

  // --- the two window modes. Three mutually exclusive outcomes behind two
  // switches (native titlebar > no window controls > integrated), so the pair
  // is checked together: the override has to be visible in the overridden row,
  // and each row's Restart now has to follow its disagreement rather than latch.
  const wcSel = '.cdbx-switch[aria-label="open the main window frameless, without window-control buttons or a shadow"]';
  const ntSel = '.cdbx-switch[aria-label="use the system window frame instead of this app\'s integrated titlebar"]';
  const wc = panel.querySelector(wcSel);
  const nt = panel.querySelector(ntSel);
  ok(!!wc, "renders the Hide window controls switch");
  ok(!!nt, "renders the Native titlebar switch");
  if (wc && nt) {
    const wcRow = wc.closest(".cdbx-row");
    const ntRow = nt.closest(".cdbx-row");
    const wcState = function () { return wcRow.querySelector(".cdbx-state").textContent; };
    ok(wcRow.querySelector(".cdbx-id").textContent === "Hide window controls", "titled Hide window controls");
    ok(ntRow.querySelector(".cdbx-id").textContent === "Native titlebar", "titled Native titlebar");
    ok(wc.getAttribute("aria-checked") === "false" && nt.getAttribute("aria-checked") === "false",
       "both off by default (opt-in)");
    ok(!wc.disabled && !nt.disabled, "both switches live when nothing locks or overrides them");
    ok(wcState() === "off - window buttons, integrated titlebar",
       "the controls row's plain wording while native is off: " + wcState());
    ok(ntRow.querySelector(".cdbx-state").textContent === "off - the titlebar is this app's own",
       "the native row's off wording holds for both other modes: " +
       ntRow.querySelector(".cdbx-state").textContent);

    // Flipping native on: the other row must SAY it is overridden, refuse the
    // click, and the native row must offer Restart now.
    nt.click();
    await sleep(80);
    ok((window.__ntCalls || []).length === 1 && window.__ntCalls[0] === true,
       "clicking it calls nativeTitlebarSet(true) exactly once: " + JSON.stringify(window.__ntCalls));
    ok(wcState() === "off - overridden by the native titlebar",
       "the overridden row says so, in its own state line: " + wcState());
    ok(wc.disabled === true, "and its switch is disabled while it cannot take effect");
    ok(wc.title === "The native titlebar is on, and it wins over this",
       "with a title that explains why: " + wc.title);
    const wcBefore = (window.__wcCalls || []).length;
    wc.click();
    await sleep(60);
    ok((window.__wcCalls || []).length === wcBefore, "a click on the disabled switch writes nothing");
    ok(restartUp(ntRow), "the native row offers Restart now: enabled true, active false");
    ok(!restartUp(wcRow), "the controls row does not - it owes nothing");

    // ... and flipping it straight back must take it away again, not leave
    // a restart owed for a change that is no longer pending.
    nt.click();
    await sleep(80);
    ok(!restartUp(ntRow), "flipping it back takes Restart now away - nothing is owed any more");
    ok(wc.disabled === false, "and the other switch is live again");
    ok(wcState() === "off - window buttons, integrated titlebar", "with its plain wording back: " + wcState());

    // The same, driven from the other row.
    wc.click();
    await sleep(80);
    ok((window.__wcCalls || []).length === wcBefore + 1 && window.__wcCalls[wcBefore] === true,
       "the controls switch writes once it is live again: " + JSON.stringify(window.__wcCalls));
    ok(wcState() === "on - no window buttons, no frame", "its on wording: " + wcState());
    ok(restartUp(wcRow), "and it offers its own Restart now");
    nt.click();
    await sleep(80);
    ok(wcState() === "on, but the native titlebar overrides it",
       "on plus native on is spelled out, not left to the reader: " + wcState());
    nt.click();
    await sleep(80);
    wc.click();
    await sleep(80);
    ok(!restartUp(wcRow) && !restartUp(ntRow), "and back to both agreeing, no Restart now on either");
  }

  // A saved window mode the running window does not have: Restart now must be up
  // from the first paint, and the override must survive the lock suffix.
  {
    window.__ntState = { ok: true, enabled: true, active: false, lockedByJsonc: false, source: "json", envForced: false };
    window.__wcState = { ok: true, enabled: false, active: false, lockedByJsonc: true, source: "jsonc", envForced: false };
    featuresItem.click();
    await sleep(200);
    const p2 = document.querySelector(".cdbx-panel");
    const wc2 = p2.querySelector(wcSel);
    const nt2 = p2.querySelector(ntSel);
    ok(!!wc2 && !!nt2, "both window rows render again on a re-entry");
    if (wc2 && nt2) {
      ok(nt2.getAttribute("aria-checked") === "true", "the native switch reflects enabled:true from disk");
      const line = wc2.closest(".cdbx-row").querySelector(".cdbx-state").textContent;
      ok(line === "off - overridden by the native titlebar - set in claude-desktop-extra.jsonc",
         "the override wording and the .jsonc lock suffix survive together: " + line);
      ok(wc2.disabled === true, "and the overridden, locked switch is disabled");
      const ntRow2 = nt2.closest(".cdbx-row");
      ok(restartUp(ntRow2),
         "the native row offers Restart now on load, because the saved mode is not the running one");
      const seen = window.__relaunchCalls;
      restartOf(ntRow2).click();
      await sleep(60);
      ok(window.__relaunchCalls === seen + 1, "its Restart now button relaunches the app");
      // The flags panel below counts the same global and expects its own click
      // to be the first one, so hand the counter back as it was found.
      window.__relaunchCalls = seen;
    }
    window.__ntState = null;
    window.__wcState = null;
  }

  // A launcher flag or env var forcing a mode on for this run. The switch must
  // keep showing what is SAVED and stay usable, the line must say both, and no
  // restart may be offered: the flag decides the next start the same way, so a
  // restart cannot close the gap and the button would be promising a lie.
  {
    window.__wcState = { ok: true, enabled: false, active: true, lockedByJsonc: false, source: "default", envForced: true };
    window.__ntState = { ok: true, enabled: false, active: false, lockedByJsonc: false, source: "default", envForced: false };
    featuresItem.click();
    await sleep(200);
    const p3 = document.querySelector(".cdbx-panel");
    const wc3 = p3.querySelector(wcSel);
    if (wc3) {
      const line = wc3.closest(".cdbx-row").querySelector(".cdbx-state").textContent;
      ok(line === "on for this run by a launcher flag - saved: off",
         "the forced row names the flag AND what is saved: " + line);
      ok(wc3.getAttribute("aria-checked") === "false",
         "the switch still shows the saved value, not the forced one");
      ok(!wc3.disabled, "and stays usable - the saved value is still the user's to change");
      ok(!restartUp(wc3.closest(".cdbx-row")),
         "no Restart now for a difference a restart cannot resolve");
    }
    // The same row with the flag on top of a saved on, so the wording is not
    // secretly keyed to the saved value being off.
    window.__wcState = { ok: true, enabled: true, active: true, lockedByJsonc: false, source: "json", envForced: true };
    featuresItem.click();
    await sleep(200);
    const wc3b = document.querySelector(".cdbx-panel").querySelector(wcSel);
    if (wc3b) {
      const line = wc3b.closest(".cdbx-row").querySelector(".cdbx-state").textContent;
      ok(line === "on for this run by a launcher flag - saved: on", "saved on, forced on: " + line);
    }

    // A flag forcing the NATIVE titlebar overrides the other row just as
    // thoroughly as a saved native does, so the other row must say so - but its
    // switch stays usable, because a flag is not something the user can undo
    // from this page and the saved value is still worth setting for a launch
    // without it.
    window.__ntState = { ok: true, enabled: false, active: true, lockedByJsonc: false, source: "default", envForced: true };
    window.__wcState = { ok: true, enabled: true, active: true, lockedByJsonc: false, source: "json", envForced: false };
    featuresItem.click();
    await sleep(200);
    const p3c = document.querySelector(".cdbx-panel");
    const wc3c = p3c.querySelector(wcSel);
    const nt3c = p3c.querySelector(ntSel);
    if (wc3c && nt3c) {
      const wcLine = wc3c.closest(".cdbx-row").querySelector(".cdbx-state").textContent;
      ok(wcLine === "on, but the native titlebar overrides it",
         "a forced native titlebar still overrides the other row: " + wcLine);
      ok(!wc3c.disabled, "and that row stays usable, since no switch here can undo a flag");
      const ntLine = nt3c.closest(".cdbx-row").querySelector(".cdbx-state").textContent;
      ok(ntLine === "on for this run by a launcher flag - saved: off",
         "while the native row names the flag and what is saved: " + ntLine);
      ok(nt3c.getAttribute("aria-checked") === "false", "its switch shows the saved off");
      ok(!restartUp(wc3c.closest(".cdbx-row")) && !restartUp(nt3c.closest(".cdbx-row")),
         "and no Restart now: the forced row cannot be resolved by a restart and the other row agrees");
    }
    window.__wcState = null;
    window.__ntState = null;
  }

  // active not a boolean: no window had been built when the value was read, so
  // there is nothing to compare and no Restart now to offer, however the saved settings
  // read.
  {
    window.__wcState = { ok: true, enabled: true, active: null, lockedByJsonc: false, source: "json", envForced: false };
    window.__ntState = { ok: true, enabled: true, active: null, lockedByJsonc: false, source: "json", envForced: false };
    featuresItem.click();
    await sleep(200);
    const p4 = document.querySelector(".cdbx-panel");
    ok(!!p4.querySelector(wcSel) && !!p4.querySelector(ntSel), "both rows still render with active unknown");
    if (p4.querySelector(wcSel) && p4.querySelector(ntSel)) {
      ok(!restartUp(p4.querySelector(wcSel).closest(".cdbx-row")) &&
         !restartUp(p4.querySelector(ntSel).closest(".cdbx-row")),
         "and no Restart now: an unknown running value is not a disagreement");
    }
    window.__wcState = null;
    window.__ntState = null;
  }

  // --- Transparent window: the switch owes a restart and gets its own Restart
  // now while it does; the transparency slider previews on input and saves on
  // change, applies live only on a window built transparent, and refuses while
  // the .jsonc or an env variable decides the value, naming the one that does
  // (the legacy windowOpacity / CLAUDE_WINDOW_OPACITY included).
  {
    const wtSel = ".cdbx-switch[aria-label='make the main window transparent']";
    featuresItem.click();
    await sleep(200);
    const p5 = document.querySelector(".cdbx-panel");
    const wt = p5.querySelector(wtSel);
    ok(!!wt, "renders the Transparent window switch");
    if (wt) {
      const wtRow = wt.closest(".cdbx-row");
      const range = wtRow.querySelector("input[type=range]");
      const val = function () { return wtRow.querySelector(".cdbx-range-val").textContent; };
      const hint = function () { return wtRow.querySelector(".cdbx-range-hint").textContent; };
      const rs = Array.from(wtRow.querySelectorAll(".cdbx-row-aside .cdbx-btn"))
        .filter(function (b) { return b.textContent === "Restart now"; })[0];
      ok(!!range && range.min === "0" && range.max === "90" && range.step === "5",
         "the row carries a 0-90 % transparency slider in steps of 5");
      ok(wtRow.querySelector(".cdbx-range-label").textContent === "Transparency", "labelled Transparency");
      ok(range && range.value === "20" && val() === "20%", "showing the saved 20 %: " + val());
      ok(range && !range.disabled, "usable while nothing locks the value");
      ok(hint() === "Saved now - applies once the transparent window is active",
         "on an opaque window the slider says it saves for later: " + hint());
      ok(!!rs && rs.classList.contains("cdbx-hide"), "a hidden Restart now sits next to the switch");

      wt.click();
      await sleep(80);
      ok(window.__wtCalls && window.__wtCalls[0] === true, "the switch writes true");
      ok(rs && !rs.classList.contains("cdbx-hide"), "after the flip the row offers Restart now");
      ok(wtRow.querySelector(".cdbx-state").textContent === "on - see-through main window (restart to apply)",
         "and its state line says a restart is owed: " + wtRow.querySelector(".cdbx-state").textContent);
      const seen = window.__relaunchCalls;
      rs.click();
      await sleep(60);
      ok(window.__relaunchCalls === seen + 1, "the row's Restart now relaunches the app");
      window.__relaunchCalls = seen;
      wt.click();
      await sleep(80);
      ok(rs.classList.contains("cdbx-hide"), "flipping back takes Restart now away again");

      range.value = "50";
      range.dispatchEvent(new Event("input"));
      await sleep(40);
      ok(val() === "50%", "dragging updates the label: " + val());
      ok(!(window.__wtlPreview || []).length, "no preview while the window is not transparent");
      range.dispatchEvent(new Event("change"));
      await sleep(60);
      ok(window.__wtlSet && window.__wtlSet.length === 1 && window.__wtlSet[0] === 0.5,
         "releasing saves 0.5: " + JSON.stringify(window.__wtlSet));
    }

    // Built transparent: input previews live, change saves.
    window.__wtState = { ok: true, enabled: true, active: true, level: 0.6, levelSource: "json",
      levelSetBy: "windowTransparencyLevel", levelLocked: false, levelEnvForced: false, lockedByJsonc: false,
      source: "json", envForced: false, nativeTitlebar: false };
    window.__wtlPreview = [];
    window.__wtlSet = [];
    featuresItem.click();
    await sleep(200);
    const wtRow2 = document.querySelector(".cdbx-panel").querySelector(wtSel).closest(".cdbx-row");
    const range2 = wtRow2.querySelector("input[type=range]");
    ok(range2.value === "60" && wtRow2.querySelector(".cdbx-range-hint").textContent === "Applies live",
       "a transparent window shows its saved 60 % and says the slider applies live");
    ok(wtRow2.querySelector(".cdbx-row-aside .cdbx-btn").classList.contains("cdbx-hide"),
       "no Restart now while the saved switch matches the window");
    range2.value = "40";
    range2.dispatchEvent(new Event("input"));
    await sleep(40);
    ok(window.__wtlPreview.length >= 1 && window.__wtlPreview[window.__wtlPreview.length - 1] === 0.4,
       "input previews the new level live: " + JSON.stringify(window.__wtlPreview));
    ok(window.__wtlSet.length === 0, "and a preview saves nothing");
    range2.dispatchEvent(new Event("change"));
    await sleep(60);
    ok(window.__wtlSet.length === 1 && window.__wtlSet[0] === 0.4, "change saves it: " + JSON.stringify(window.__wtlSet));

    // Locked by the .jsonc, then forced by the env var: disabled, with the why.
    const lockedRow = async function (patch) {
      window.__wtState = Object.assign({}, window.__wtState, patch);
      featuresItem.click();
      await sleep(200);
      const r = document.querySelector(".cdbx-panel").querySelector(wtSel).closest(".cdbx-row");
      return { disabled: r.querySelector("input[type=range]").disabled, hint: r.querySelector(".cdbx-range-hint").textContent };
    };
    let lk = await lockedRow({ levelSource: "jsonc-locked", levelSetBy: "windowTransparencyLevel", levelLocked: true });
    ok(lk.disabled && lk.hint === "Set by windowTransparencyLevel in claude-desktop-extra.jsonc - edit that file to change this",
       "a .jsonc windowTransparencyLevel disables the slider and says where it is set: " + lk.hint);
    lk = await lockedRow({ levelSource: "jsonc-locked", levelSetBy: "windowOpacity", levelLocked: true });
    ok(lk.disabled && lk.hint === "Set by windowOpacity in claude-desktop-extra.jsonc - edit that file to change this",
       "a legacy .jsonc windowOpacity locks it too, named as such: " + lk.hint);
    lk = await lockedRow({ levelSource: "env", levelSetBy: "CLAUDE_WINDOW_TRANSPARENCY_LEVEL", levelLocked: false, levelEnvForced: true });
    ok(lk.disabled && lk.hint === "Set by CLAUDE_WINDOW_TRANSPARENCY_LEVEL - unset it to change this here",
       "CLAUDE_WINDOW_TRANSPARENCY_LEVEL disables it, naming the variable: " + lk.hint);
    lk = await lockedRow({ levelSource: "env", levelSetBy: "CLAUDE_WINDOW_OPACITY", levelLocked: false, levelEnvForced: true });
    ok(lk.disabled && /^Set by CLAUDE_WINDOW_OPACITY /.test(lk.hint),
       "the legacy CLAUDE_WINDOW_OPACITY is named when it decides: " + lk.hint);

    // A switch forced by CLAUDE_WINDOW_TRANSPARENCY: no restart can close the gap.
    window.__wtState = { ok: true, enabled: false, active: true, level: 0.2, levelSource: "default",
      levelSetBy: "windowTransparencyLevel", levelLocked: false, levelEnvForced: false, lockedByJsonc: false,
      source: "default", envForced: true, nativeTitlebar: false };
    featuresItem.click();
    await sleep(200);
    const row3 = document.querySelector(".cdbx-panel").querySelector(wtSel).closest(".cdbx-row");
    ok(row3.querySelector(".cdbx-row-aside .cdbx-btn").classList.contains("cdbx-hide"),
       "no Restart now when CLAUDE_WINDOW_TRANSPARENCY decides the run");
    window.__wtState = null;
  }

  // Back to the default fixture for the rest of this walk-through. The panel
  // element itself is reused across renders, so the panel handle still points
  // at it - only the nodes captured above are gone, and everything below
  // re-queries. (No backticks in here: this whole driver is one String.raw
  // template, and one stray backtick ends it.)
  featuresItem.click();
  await sleep(200);

  // The theme picker: the only switch that is on with nothing on disk, because
  // the shortcut is how a fresh install finds the themes at all.
  const pickSel = ".cdbx-switch[aria-label='open the theme gallery with Ctrl+Shift+T']";
  const pick = panel.querySelector(pickSel);
  ok(!!pick, "the theme picker switch renders in the Community Features panel");
  if (pick) {
    const pickRow = pick.closest(".cdbx-row");
    ok(pickRow.querySelector(".cdbx-id").textContent === "Theme picker", "titled Theme picker");
    ok(pick.getAttribute("aria-checked") === "true",
       "it is on when nothing on disk turned it off");
    ok(pickRow.querySelector(".cdbx-state").textContent.indexOf("Ctrl+Shift+T opens the gallery") >= 0,
       "the state line names the chord: " + pickRow.querySelector(".cdbx-state").textContent);
    pick.click();
    await sleep(60);
    ok(window.__pickerCalls.length === 1 && window.__pickerCalls[0] === false,
       "clicking it calls pickerSet(false) exactly once: " + JSON.stringify(window.__pickerCalls));
    ok(pickRow.querySelector(".cdbx-state").textContent.indexOf("Ctrl+Shift+T is left to Claude") >= 0,
       "and the state line follows the write");
    pick.click();
    await sleep(60);
    ok(pick.getAttribute("aria-checked") === "true", "and it turns back on");
  }

  // This panel carries no STANDING restart notice, so every row has to say for
  // itself which of the two it is - verified per feature against the code that
  // consumes each pref, see the comment above renderFeatures. The window modes
  // are the only rows a restart is allowed to reach: they are BrowserWindow
  // constructor options with no live setter on Electron 44. Every other row
  // must promise live, and a row that quietly stops promising it trips this.
  // The rows that are NOT live: the two window modes (the frame is fixed when the
  // window is created), large-session loading (the limits are handed to the
  // session manager when it is constructed at startup) and non-Anthropic gateway
  // models (the model list is built at startup).
  const RESTART_ROWS = ["Hide window controls", "Native titlebar", "Load large sessions in full",
    "Allow non-Anthropic models"];
  // Transparent window is both: its switch needs a restart, its slider is live,
  // and its note has to say each.
  const MIXED_ROWS = ["Transparent window"];
  // Computer Use has its own entry now: none of its rows is left here. The one
  // exception is the community switch "Escape stops Computer Use" under its own
  // Computer Use group headline: without exactly that row and that headline,
  // no "Computer Use" text may appear anywhere in Community Features, apart
  // from the action name "Stop Computer Use" in the Custom shortcuts note.
  (function () {
    const copy = panel.cloneNode(true);
    let escRows = 0, cuHeads = 0, scNames = 0;
    Array.prototype.forEach.call(copy.querySelectorAll(".cdbx-row"), function (r) {
      const id = r.querySelector(".cdbx-id");
      if (id && id.textContent === "Escape stops Computer Use") { escRows++; r.remove(); }
      // The Custom shortcuts row lists its actions by name; "Stop Computer
      // Use" is one of them, a shortcut action and no Computer Use switch.
      else if (id && id.textContent === "Custom shortcuts") {
        Array.prototype.forEach.call(r.querySelectorAll(".cdbx-note"), function (n) {
          if (n.textContent.split("Stop Computer Use").length === 2) {
            scNames++;
            n.textContent = n.textContent.replace("Stop Computer Use", "");
          }
        });
      }
    });
    Array.prototype.forEach.call(copy.querySelectorAll(".cdbx-group"), function (g) {
      if (g.firstElementChild && g.firstElementChild.textContent === "Computer Use") {
        cuHeads++;
        const sub = g.children[1];
        g.firstElementChild.remove();
        if (sub && sub.textContent === "Computer Use on Linux") sub.remove();
      }
    });
    ok(escRows === 1 && cuHeads === 1 && scNames <= 1 && !/Computer Use/.test(copy.textContent) &&
       !Array.prototype.some.call(panel.querySelectorAll(".cdbx-sec-t"), function (n) { return /Computer Use|Options/.test(n.textContent); }),
       "no Computer Use text in Community Features except the one Escape switch row, its group headline and the action name in the Custom shortcuts note (" + escRows + " row, " + cuHeads + " headline, " + scNames + " action name)");
  })();
  const rowNotes = Array.from(panel.querySelectorAll(".cdbx-row")).map(function (r) {
    return {
      title: r.querySelector(".cdbx-id").textContent,
      note: r.querySelector(".cdbx-note").textContent.toLowerCase()
    };
  });
  const mixedRows = rowNotes.filter(function (r) { return MIXED_ROWS.indexOf(r.title) >= 0; });
  const liveRows = rowNotes.filter(function (r) {
    return RESTART_ROWS.indexOf(r.title) < 0 && MIXED_ROWS.indexOf(r.title) < 0;
  });
  const restartRows = rowNotes.filter(function (r) { return RESTART_ROWS.indexOf(r.title) >= 0; });
  const missing = function (list, needle, want) {
    return list.filter(function (r) { return (r.note.indexOf(needle) >= 0) !== want; })
      .map(function (r) { return r.title; }).join(",");
  };
  ok(mixedRows.length === MIXED_ROWS.length && !missing(mixedRows, "applies live", true) &&
     !missing(mixedRows, "after a restart", true),
     "the mixed rows say both applies live and after a restart; these do not: " +
     missing(mixedRows, "applies live", true) + missing(mixedRows, "after a restart", true));
  ok(liveRows.length === rowNotes.length - RESTART_ROWS.length - MIXED_ROWS.length && liveRows.length > 0,
     "the panel is " + liveRows.length + " live rows plus the " + RESTART_ROWS.length + " restart-needing rows");
  ok(!missing(liveRows, "applies live", true),
     "every live row's note says it applies live; these do not: " + missing(liveRows, "applies live", true));
  ok(restartRows.length === RESTART_ROWS.length && !missing(restartRows, "after a restart", true),
     "and each restart-needing row's note says it takes effect after a restart; these do not: " +
     missing(restartRows, "after a restart", true));
  ok(!missing(restartRows, "applies live", false),
     "and neither of them also claims to apply live: " + missing(restartRows, "applies live", false));

  // --- the filter bar. Rows are HIDDEN, never re-rendered: a redraw would
  // re-fire every row's async read and lose the state the user just set.
  const box = panel.querySelector(".cdbx-search");
  ok(!!box, "the panel has a filter bar");
  if (box) {
    ok(document.activeElement === box, "the filter has the caret when the panel opens, ready to type into");
    ok(/^Filter \d+ features by name or description$/.test(box.placeholder),
       "which says what it filters: " + box.placeholder);
    // Group headlines: four, in order, with the Pull requests subgroup under Code.
    const groupNodes = Array.from(panel.querySelectorAll(".cdbx-group"));
    const topGroups = groupNodes.filter(function (g) { return !g.classList.contains("cdbx-group-sub"); });
    const gtitle = function (g) { return g.firstElementChild.textContent; };
    ok(topGroups.map(gtitle).join("|") === "Code|App and window|Models and 3P|Computer Use",
       "four group headlines in order: " + topGroups.map(gtitle).join("|"));
    ok(topGroups.map(function (g) { return g.children[1].textContent; }).join("|") ===
       "Code tab: panels, files and sessions|Look and behavior of the app window, tray and theme|Extra models and gateway options|Computer Use on Linux",
       "each headline has its one-line subtitle");
    const subGroup = groupNodes.filter(function (g) { return g.classList.contains("cdbx-group-sub"); });
    ok(subGroup.length === 1 && gtitle(subGroup[0]) === "Pull requests" && subGroup[0].parentElement === topGroups[0] &&
       subGroup[0].children[1].textContent === "Auto-fix and auto-archive for your GitHub PRs",
       "Pull requests is the one subgroup, inside Code, with its subtitle");
    ok(groupNodes.every(function (g) { return g.firstElementChild.classList.contains("cdbx-grouphdr"); }) &&
       subGroup[0].firstElementChild.classList.contains("cdbx-grouphdr-sub"),
       "every Community group headline carries cdbx-grouphdr, the subgroup also cdbx-grouphdr-sub");
    ok(Array.from(panel.querySelectorAll(".cdbx-grouphdr")).length === groupNodes.length &&
       Array.from(panel.querySelectorAll(".cdbx-sec-h:not(.cdbx-grouphdr)")).every(function (h) { return !h.closest(".cdbx-group"); }),
       "no other heading carries the class");
    const titlesIn = function (g, own) {
      return Array.from(g.querySelectorAll(".cdbx-row .cdbx-id")).filter(function (n) {
        return !own || n.closest(".cdbx-group") === g;
      }).map(function (n) { return n.textContent; });
    };
    ok(titlesIn(topGroups[0], true).join("|") === "Sessions in the sidebar|System info in the side panel|Temperature unit|Files quick open|Load large sessions in full|Code session instructions|Native dialog with 'Allow always' for starting other sessions|Jira issue tracker",
       "Code rows in order, the session dialog before the subgroup: " + titlesIn(topGroups[0], true).join("|"));
    ok(titlesIn(subGroup[0]).join("|") === "Trusted Auto-fix PR authors|Auto-fix notices: ready to merge, comments after merge|Auto-archive delay after a PR merges or closes",
       "Pull requests rows: " + titlesIn(subGroup[0]).join("|"));
    // The harness bridge has no tray or developer-tools halves, so those two rows are skipped here.
    const appOrder = ["Hide window controls", "Native titlebar", "Transparent window", "Always use the white tray icon", "Theme picker", "Custom shortcuts", "Frosted message input", "Frost only the input field", "GitHub alert callouts", "Alert icons", "Developer tools"];
    ok(titlesIn(topGroups[1]).join("|") === appOrder.filter(function (t) { return titlesIn(topGroups[1]).indexOf(t) >= 0; }).join("|") &&
       titlesIn(topGroups[1]).length >= 4,
       "App and window rows in order: " + titlesIn(topGroups[1]).join("|"));
    ok(titlesIn(topGroups[2]).join("|") === "Custom models|Allow non-Anthropic models",
       "Models and 3P rows: " + titlesIn(topGroups[2]).join("|"));
    ok(!panel.querySelector(".cdbx-row ~ .cdbx-sec-h, .cdbx-list > .cdbx-sec-h") &&
       Array.from(panel.querySelectorAll(".cdbx-sec-t")).length === 0,
       "no per-row section label is left");

    const heads = groupNodes;
    const visible = function () {
      return heads.filter(function (h) { return h.style.display !== "none"; }).map(gtitle);
    };
    ok(visible().length === heads.length, "every group is visible before typing");
    // The trusted-authors row is a list editor, not a switch, so count switches rather than heads.
    const switchesBefore = panel.querySelectorAll(".cdbx-switch").length;

    await type("files quick open");
    ok(visible().join(",") === "Code",
       "a title match leaves only its group: " + visible().join(","));
    ok(!!panel.querySelector(".cdbx-row .cdbx-id"), "the matching row is still in the DOM");
    ok(panel.querySelectorAll(".cdbx-switch").length === switchesBefore,
       "no row was re-rendered - all switches survive the filter (" +
       panel.querySelectorAll(".cdbx-switch").length + ")");
    ok(window.__quickOpenCalls.length === 1 && window.__pickerCalls.length === 2,
       "and no read or write was fired again: " +
       JSON.stringify(window.__quickOpenCalls) + JSON.stringify(window.__pickerCalls));

    await type("ctrl+shift+t");
    ok(visible().join(",") === "App and window",
       "a note match works too: " + visible().join(","));

    // Words that only live in a row's note or keywords still find it.
    await type("gallery");
    ok(visible().join(",") === "App and window", "a word only in the note or keywords finds its row: " + visible().join(","));
    await type("keep this session");
    ok(visible().join(",") === "Code,Pull requests", "a word only in the archive-delay note finds it, under Code and Pull requests: " + visible().join(","));
    await type("deepseek");
    ok(visible().join(",") === "Models and 3P",
       "a word in the model rows opens only Models and 3P: " + visible().join(","));
    await type("pull requests");
    ok(visible().join(",") === "", "a headline alone is not searchable text: " + visible().join(","));

    await type("no such feature");
    ok(visible().length === 0, "a needle nothing matches hides every row and every group headline");
    const empty = panel.querySelector(".cdbx-empty");
    ok(!!empty && empty.style.display !== "none" &&
       empty.textContent === "No feature matches that filter.",
       "and the empty state says so");

    await type("");
    ok(visible().length === heads.length, "clearing the filter brings every group and row back");
    ok(panel.querySelector(".cdbx-empty").style.display === "none", "and hides the empty state");
  }

  // Locked: a hand-edited claude-desktop-extra.jsonc wins the startup merge, so
  // a fresh mount must render disabled with the "edit that file" affordance -
  // not just decline the write. Leave the panel and come back so renderFeatures
  // re-reads quickOpenRead()/pickerRead() against the updated fixture state.
  document.getElementById("row-account").click();
  await sleep(30);
  window.__quickOpenState = { ok: true, enabled: true, lockedByJsonc: true, source: "jsonc-locked" };
  window.__pickerState = { ok: true, enabled: false, lockedByJsonc: true };
  window.__archiveGraceState = { ok: true, minutes: 30, lockedByJsonc: true, warning: null };
  featuresItem.click();
  await sleep(120);
  const panel2 = document.querySelector(".cdbx-panel");
  {
    const preset2 = panel2 && panel2.querySelector('#cdbx-archive-grace-preset');
    ok(!!preset2, "the archive delay row renders again after remounting the panel");
    if (preset2) {
      const row2 = preset2.closest('.cdbx-row'), line = row2.querySelector('.cdbx-state').textContent;
      ok(preset2.value === '30' && preset2.disabled && row2.querySelector('button').disabled,
         "a .jsonc-locked archive delay shows its value with the preset and Save disabled");
      ok(line === "30 minutes after confirmation - set in claude-desktop-extra.jsonc; edit that file to change this",
         "and the state line names the file to edit: " + line);
    }
    window.__archiveGraceState = null;
  }
  const qo2 = panel2 && panel2.querySelector(qoSel);
  ok(!!qo2, "the Files quick open switch renders again after remounting the panel");
  if (qo2) {
    ok(qo2.getAttribute("aria-checked") === "true", "a locked response still reports its real state (on)");
    ok(qo2.disabled, "but the switch is disabled once the .jsonc locks it");
    ok(qo2.title.indexOf("claude-desktop-extra.jsonc") >= 0,
       "and names the file to edit: " + qo2.title);
    ok(qo2.closest(".cdbx-row").querySelector(".cdbx-state").textContent
         .indexOf("claude-desktop-extra.jsonc") >= 0,
       "the state line says so too");
  }
  const pick2 = panel2 && panel2.querySelector(pickSel);
  ok(!!pick2, "the theme picker switch renders again after remounting the panel");
  if (pick2) {
    ok(pick2.getAttribute("aria-checked") === "false",
       "an explicit false in the .jsonc turns the shortcut off");
    ok(pick2.disabled, "and the switch is disabled because that file wins");
    ok(pick2.title.indexOf("claude-desktop-extra.jsonc") >= 0,
       "naming the file to edit: " + pick2.title);
  }
  // Load large sessions in full, against three more fixtures. Each remount
  // re-reads transcriptLimitsRead(), which is the only way to see these states:
  // the row's "restart owed" wording compares the SWITCH with what the running
  // app was started with, and only a fresh read changes the latter.
  async function remountTl(state) {
    document.getElementById("row-account").click();
    await sleep(30);
    window.__tlState = state;
    featuresItem.click();
    await sleep(120);
    const p = document.querySelector(".cdbx-panel");
    const sw = p && p.querySelector('.cdbx-switch[aria-label="load large Code sessions in full"]');
    return sw ? { sw: sw, state: sw.closest(".cdbx-row").querySelector(".cdbx-state").textContent } : null;
  }
  {
    const base = { ok: true, mainMiB: 512, subagentMiB: 384 };
    const locked = await remountTl(Object.assign({}, base, { enabled: true, lockedByJsonc: true, source: "jsonc-locked",
      activeNow: true, activeMainMiB: 512, activeSubagentMiB: 384, pendingRestart: false }));
    ok(!!locked, "the large-sessions switch renders again after remounting");
    if (locked) {
      ok(locked.sw.getAttribute("aria-checked") === "true", "locked: still reports its real state (on)");
      ok(locked.sw.disabled, "locked: the switch is disabled once the .jsonc holds it");
      ok(locked.sw.title.indexOf("claude-desktop-extra.jsonc") >= 0, "locked: names the file to edit: " + locked.sw.title);
      ok(locked.state === "on - up to 512 MiB main, 384 MiB subagents - set in claude-desktop-extra.jsonc",
         "locked and already running with it: shows the file's numbers, no restart wording: " + locked.state);
    }
    const changed = await remountTl(Object.assign({}, base, { mainMiB: 300, subagentMiB: 192, enabled: true,
      lockedByJsonc: false, source: "json", activeNow: true, activeMainMiB: 256, activeSubagentMiB: 192, pendingRestart: true }));
    ok(!!changed && changed.state === "on - 300 MiB main, 192 MiB subagents after a restart",
       "numbers edited since the app started: the row says a restart is owed: " + (changed && changed.state));
    const offRunning = await remountTl(Object.assign({}, base, { mainMiB: 256, subagentMiB: 192, enabled: false,
      lockedByJsonc: false, source: "default", activeNow: true, activeMainMiB: 256, activeSubagentMiB: 192, pendingRestart: true }));
    ok(!!offRunning && offRunning.state === "off - Anthropic's limits after a restart",
       "switched off while the app runs on: the row says Anthropic's limits return after a restart: " + (offRunning && offRunning.state));
    window.__tlState = undefined;
  }
  window.__pickerState = { ok: true, enabled: true, lockedByJsonc: null };

  // The downstream Windows build carries this page; there the Escape switch's
  // main side answers "Linux only": the row hides, and so does the "Computer
  // Use" group it was the only row of (no empty headline left behind).
  {
    window.__cuEscState = { ok: false, error: "Escape stops Computer Use is Linux only" };
    featuresItem.click();
    await sleep(150);
    const wp = document.querySelector(".cdbx-panel");
    const heads = Array.from(wp.querySelectorAll(".cdbx-group")).filter(function (g) { return g.style.display !== "none"; })
      .map(function (g) { return g.firstElementChild.textContent; });
    const escRow = Array.from(wp.querySelectorAll(".cdbx-row .cdbx-id")).some(function (n) { return n.textContent === "Escape stops Computer Use"; });
    ok(heads.indexOf("Computer Use") < 0 && !escRow && heads.join("|") === "Code|Pull requests|App and window|Models and 3P",
       "win32 ('Linux only'): no Escape row and no 'Computer Use' headline; the other groups stay: " + heads.join("|"));
    window.__cuEscState = undefined;
    featuresItem.click();
    await sleep(150);
    const lp = document.querySelector(".cdbx-panel");
    ok(Array.from(lp.querySelectorAll(".cdbx-group")).some(function (g) { return g.style.display !== "none" && g.firstElementChild.textContent === "Computer Use"; }),
       "Linux again: the Computer Use group is back");
  }
  // GitHub alert callouts & Alert icons: toggle live in Community Features, and
  // hide on the downstream Windows build when main answers "Linux only".
  {
    const gaSel = '.cdbx-switch[aria-label="GitHub alert callouts"]';
    const giSel = '.cdbx-switch[aria-label="Alert icons"]';
    const gp = document.querySelector(".cdbx-panel");
    const ga = gp && gp.querySelector(gaSel);
    const gi = gp && gp.querySelector(giSel);
    ok(!!ga && !!gi, "renders the GitHub alert callouts and Alert icons switches");
    if (ga && gi) {
      ok(ga.getAttribute("aria-checked") === "false" && gi.getAttribute("aria-checked") === "false",
         "both GitHub alert switches start off by default");
      ga.click();
      await sleep(40);
      gi.click();
      await sleep(40);
      ok((window.__ghAlertsCalls || []).join(",") === "true" && ga.getAttribute("aria-checked") === "true" &&
         (window.__ghIconsCalls || []).join(",") === "true" && gi.getAttribute("aria-checked") === "true",
         "both GitHub alert switches toggle live");
      ga.click();
      await sleep(40);
      gi.click();
      await sleep(40);
      ok(ga.getAttribute("aria-checked") === "false" && gi.getAttribute("aria-checked") === "false",
         "and both GitHub alert switches restore cleanly");
    }
    window.__ghAlertsState = { ok: false, error: "GitHub alert callouts are Linux only" };
    window.__ghIconsState = { ok: false, error: "GitHub alert callouts are Linux only" };
    featuresItem.click();
    await sleep(150);
    const wp2 = document.querySelector(".cdbx-panel");
    ok(!wp2.querySelector(gaSel) && !wp2.querySelector(giSel),
       "win32 ('Linux only'): both GitHub alert switches hide");
    window.__ghAlertsState = undefined;
    window.__ghIconsState = undefined;
  }
  // Sessions in the sidebar: toggles live in Community Features, and hides on
  // the downstream Windows build when main answers "Linux only".
  {
    const ssSel = '.cdbx-switch[aria-label="Sessions in the sidebar"]';
    const sp = document.querySelector(".cdbx-panel");
    const ss = sp && sp.querySelector(ssSel);
    ok(!!ss, "renders the Sessions in the sidebar switch");
    if (ss) {
      ok(ss.getAttribute("aria-checked") === "false", "Sessions in the sidebar starts off by default");
      ss.click();
      await sleep(40);
      ok((window.__sidebarSessionsCalls || []).join(",") === "true" && ss.getAttribute("aria-checked") === "true",
         "Sessions in the sidebar toggles live");
      ss.click();
      await sleep(40);
      ok(ss.getAttribute("aria-checked") === "false", "and Sessions in the sidebar restores cleanly");
    }
    window.__sidebarSessionsState = { ok: false, error: "the Sessions sidebar row is Linux only" };
    featuresItem.click();
    await sleep(150);
    const wp3 = document.querySelector(".cdbx-panel");
    ok(!wp3.querySelector(ssSel), "win32 ('Linux only'): Sessions in the sidebar switch hides");
    window.__sidebarSessionsState = undefined;
  }
  // System info in the side panel: the switch toggles live; the unit select
  // starts at Fahrenheit, saves Celsius, rolls back on a failed save, locks
  // for the .jsonc, and both rows hide on win32 ("Linux only").
  {
    const siSel = '.cdbx-switch[aria-label="System info in the side panel"]';
    const unitSel = 'select[aria-label="Temperature unit"]';
    let sp = document.querySelector(".cdbx-panel");
    const si = sp && sp.querySelector(siSel);
    ok(!!si && si.getAttribute("aria-checked") === "false", "renders the System info switch, off by default");
    if (si) {
      si.click();
      await sleep(40);
      ok((window.__sysInfoCalls || []).join(",") === "true" && si.getAttribute("aria-checked") === "true", "System info toggles live");
    }
    const unit = sp && sp.querySelector(unitSel);
    ok(!!unit && unit.value === "F" && unit.disabled === false && unit.closest(".cdbx-list") === (si && si.closest(".cdbx-list")),
       "the Temperature unit select sits in the same card, Fahrenheit by default");
    if (unit) {
      unit.value = "C";
      unit.dispatchEvent(new Event("change"));
      await sleep(40);
      ok((window.__sysUnitCalls || []).join(",") === "C" && unit.value === "C" && unit.disabled === false, "choosing Celsius saves it");
      window.__sysUnitFail = true;
      unit.value = "F";
      unit.dispatchEvent(new Event("change"));
      await sleep(40);
      ok(unit.value === "C" && unit.disabled === false, "a failed save rolls the select back");
      window.__sysUnitFail = false;
    }
    window.__sysUnitState = { ok: true, unit: "C", lockedByJsonc: true };
    featuresItem.click();
    await sleep(150);
    sp = document.querySelector(".cdbx-panel");
    const locked = sp.querySelector(unitSel);
    ok(!!locked && locked.disabled === true && locked.value === "C", "a .jsonc value locks the select");
    window.__sysUnitState = undefined;
    window.__sysInfoState = { ok: false, error: "System info in the side panel is Linux only" };
    featuresItem.click();
    await sleep(150);
    sp = document.querySelector(".cdbx-panel");
    ok(!sp.querySelector(siSel) && !sp.querySelector(unitSel), "win32 ('Linux only'): the switch and the unit select hide");
    window.__sysInfoState = undefined;
    window.__sysInfoOn = false;
  }
  // Jira issue tracker: the i beside the token label holds the scope list (hover or focus shows it,
  // a click pins it, Escape or a click outside closes it); Test connection reports one line per feature.
  featuresItem.click();
  await sleep(150);
  const jiraToken = document.getElementById("cdbx-jira-token");
  ok(!!jiraToken, "renders the Jira card");
  if (jiraToken) {
    const card = jiraToken.closest(".cdbx-row");
    const jiraFoldBtn = card.querySelector(".cdbx-fold-btn");
    const jiraFoldBody = document.getElementById("cdbx-jira-config");
    ok(!!jiraFoldBtn && !!jiraFoldBody && jiraFoldBody.hidden === true && jiraFoldBtn.getAttribute("aria-expanded") === "false",
       "Jira config starts collapsed behind its Configure button");
    jiraFoldBtn.click();
    ok(jiraFoldBody.hidden === false && jiraFoldBtn.getAttribute("aria-expanded") === "true", "clicking Configure expands Jira config");
    const field = jiraToken.closest(".cdbx-jira-field");
    const info = field && field.querySelector('button[aria-label="Which scopes the token needs"]');
    const pop = info && document.getElementById(info.getAttribute("aria-controls") || "");
    ok(!!info && !!pop, "the token label has an i that controls a scope popover");
    if (info && pop) {
      const shown = function () { return !pop.hidden && info.getAttribute("aria-expanded") === "true"; };
      ok(!shown(), "the scope popover starts hidden");
      info.parentElement.dispatchEvent(new MouseEvent("mouseenter"));
      ok(shown(), "hover shows it");
      info.parentElement.dispatchEvent(new MouseEvent("mouseleave"));
      ok(!shown(), "leaving hides it");
      info.dispatchEvent(new FocusEvent("focus"));
      ok(shown(), "keyboard focus shows it");
      ok(pop.firstElementChild && pop.firstElementChild.textContent === "A classic token needs no scopes. A scoped token needs these:",
         "it opens with the classic-token line: " + (pop.firstElementChild && pop.firstElementChild.textContent));
      const groups = Array.prototype.map.call(pop.querySelectorAll(".cdbx-jira-scope-group"), function (g) {
        return g.querySelector(".cdbx-jira-scope-name").textContent + ": " + Array.prototype.map.call(g.querySelectorAll("code"), function (c) { return c.textContent; }).join(" ");
      });
      ok(groups.join(" | ") === "Basic: read:jira-work read:jira-user write:jira-work | Board and Backlog: read:board-scope:jira-software read:project:jira | Scrum boards only, untested: read:sprint:jira-software",
         "the groups come from pref:read: " + groups.join(" | "));
      info.dispatchEvent(new FocusEvent("blur"));
      ok(!shown(), "blur hides it while not pinned");
      info.click();
      ok(shown(), "a click pins it");
      info.dispatchEvent(new FocusEvent("blur"));
      ok(shown(), "a pinned popover stays on blur, so the scope names can be selected");
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      ok(!shown(), "Escape closes it");
      info.click();
      pop.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
      ok(shown(), "a click inside the popover keeps it");
      document.body.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
      ok(!shown(), "a click outside closes it");
    }
    const testBtn = Array.prototype.filter.call(card.querySelectorAll("button"), function (b) { return b.textContent === "Test connection"; })[0];
    testBtn.click();
    await sleep(80);
    const state = card.querySelector(".cdbx-jira-form .cdbx-state");
    ok(state.textContent === "Connected as Ada · scoped token", "the head line names the token type: " + state.textContent);
    const lines = Array.prototype.map.call(card.querySelectorAll(".cdbx-jira-checks li"), function (li) { return li.getAttribute("data-state") + " " + li.textContent; });
    ok(lines.join(" | ") === "ok Tickets: OK | failed Board and Backlog: Probably missing read:board-scope:jira-software (inferred). The list groups by status instead. | not-checked Board view columns: Not checked: no project with a board",
       "one line per feature: " + lines.join(" | "));
    // Save with a new site and no token: main clears the token (pref:set answers with pref:read's
    // shape and tokenSet false), and the card says so instead of "saved".
    const view = function (site, tokenSet) {
      return { ok: true, enabled: true, locked: false, site: site, email: "dev@example.com", tokenSet: tokenSet, keyringOk: true, keyringBackend: "gnome_libsecret",
        template: "", defaultTemplate: "Work on {{key}}", scopes: [] };
    };
    const saveBtn = Array.prototype.filter.call(card.querySelectorAll("button"), function (b) { return b.textContent === "Save site, email and token"; })[0];
    const siteIn = document.getElementById("cdbx-jira-site");
    window.__jiraSets = [];
    window.__jiraSetRes = view("https://acme.atlassian.net", true);
    saveBtn.click();
    await sleep(80);
    ok(JSON.stringify(window.__jiraSets) === JSON.stringify([{ site: "https://acme.atlassian.net", email: "dev@example.com" }]), "Save sends site and email, no token: " + JSON.stringify(window.__jiraSets));
    ok(state.textContent === "Token saved, encrypted by the system keyring.", "the same site keeps the token: " + state.textContent);
    siteIn.value = "https://other.atlassian.net";
    window.__jiraSetRes = view("https://other.atlassian.net", false);
    saveBtn.click();
    await sleep(80);
    ok(state.textContent === "The site changed, so the saved token was cleared. Enter the API token for https://other.atlassian.net and save again.",
       "a new site says the token was cleared: " + state.textContent);
    ok(window.__jiraSets.length === 2 && !("token" in window.__jiraSets[1]), "no extra IPC: one pref:set per save");
    window.__jiraSetRes = null;
    jiraFoldBtn.click();
    ok(jiraFoldBody.hidden === true && jiraFoldBtn.getAttribute("aria-expanded") === "false", "clicking Hide collapses Jira config");
  }
}

// Anthropic Features: everything that used to sit below our own switches -
// Anthropic's GrowthBook flags, the restart notice they need, the filter over
// them and the one config file the panel links.
// The Models panel: providers and models drawn from the bridge's state, the
// forms that write them back, and the write-only key. Every assertion is
// observable DOM or a recorded bridge call.
// Computer Use on a background display (issue #300): the Experimental row and
// the setup page behind its Set up button. Pinned here: the row only exists
// with the whole cuBackground* bridge, a .jsonc lock makes the row AND the page
// read-only, the user's own desktop is listed but never selectable or probed,
// and previews are taken only on request.
async function cubgPanel(cuItem) {
  const SW = '.cdbx-switch[aria-label="let Computer Use work on a background display instead of your desktop"]';
  const base = window.__cubgBase;
  async function remount() {
    document.getElementById("row-account").click();
    await sleep(20);
    cuItem.click();
    await sleep(50);
    return document.querySelector(".cdbx-panel");
  }
  async function openSetup(panel) {
    const sw = panel.querySelector(SW);
    const btn = sw && Array.prototype.filter.call(sw.closest(".cdbx-row").querySelectorAll(".cdbx-btn"),
      function (b) { return b.textContent === "Set up"; })[0];
    ok(!!btn, "the row carries a Set up button");
    if (!btn) return null;
    btn.click();
    await sleep(60);
    return document.querySelector(".cdbx-panel .cdbx-cubg");
  }

  window.__cubgState = Object.assign({}, base);
  let panel = await remount();
  let sw = panel.querySelector(SW);
  ok(!!sw, "renders the background display row");
  if (!sw) return;
  let row = sw.closest(".cdbx-row");
  const badge = row.querySelector(".cdbx-id .cdbx-exp");
  ok(!!badge && badge.textContent === "Experimental", "the title carries the Experimental badge");
  ok(row.querySelector(".cdbx-id").firstChild.textContent === "Computer Use on a background display", "titled Computer Use on a background display");
  ok(/next Computer Use start/.test(row.querySelector(".cdbx-note").textContent), "the note says it applies from the next Computer Use start");
  ok(row.querySelector(".cdbx-state").textContent === "off - no display chosen yet (Set up)",
     "state with nothing chosen: " + row.querySelector(".cdbx-state").textContent);
  ok(!sw.disabled, "the switch is usable when the .jsonc does not lock it");

  const restartOf = function (r) {
    return Array.prototype.filter.call(r.querySelectorAll(".cdbx-row-aside .cdbx-btn"),
      function (x) { return x.textContent === "Restart now"; })[0] || null;
  };
  const rs0 = restartOf(row);
  ok(!rs0 || rs0.classList.contains("cdbx-hide"), "off KDE: no Restart now on the row");

  // A KDE session that started in kwin mode: the row is a restart row.
  window.__cubgState = Object.assign({}, base, { config: { enabled: false, kind: "x11", display: ":99" },
    startedWith: { enabled: false, kwinMode: true, kdeWayland: true, restartOnChange: true } });
  panel = await remount();
  sw = panel.querySelector(SW);
  row = sw.closest(".cdbx-row");
  const rs = restartOf(row);
  ok(!!rs && rs.classList.contains("cdbx-hide"), "kwin session, nothing flipped: Restart now present but hidden");
  sw.click();
  await sleep(30);
  ok(!!rs && !rs.classList.contains("cdbx-hide") && /after a restart/.test(row.querySelector(".cdbx-state").textContent),
     "kwin session: flipping on shows Restart now and says after a restart: " + row.querySelector(".cdbx-state").textContent);
  sw.click();
  await sleep(30);
  ok(!!rs && rs.classList.contains("cdbx-hide"), "and flipping back hides it again");
  window.__cubgState = Object.assign({}, base, { enabled: true, config: { enabled: true, kind: "x11", display: ":99" },
    startedWith: { enabled: false, kwinMode: true, kdeWayland: true, restartOnChange: true } });
  panel = await remount();
  const pg = await openSetup(panel);
  ok(/takes effect after a restart/.test(row.querySelector(".cdbx-note").textContent) &&
     !/next Computer Use start/.test(row.querySelector(".cdbx-note").textContent),
     "kwin session: the row note says a restart, not the next Computer Use start");
  ok(!!pg && /takes effect after a restart/.test(document.querySelector(".cdbx-panel .cdbx-sub").textContent),
     "kwin session: so does the setup page intro");
  ok(!!pg && !!pg.querySelector(".cdbx-cubg-restart") &&
     Array.prototype.some.call(pg.querySelectorAll(".cdbx-cubg-restart .cdbx-btn"), function (x) { return x.textContent === "Restart now"; }),
     "kwin session, saved differs from start: the setup page offers Restart now");
  window.__cubgCalls = { set: [], thumb: [], probe: [], test: 0 };

  // Partial install: one channel missing in the preload -> no row at all.
  const savedProbe = window.cdbExtra.cuBackgroundProbe;
  delete window.cdbExtra.cuBackgroundProbe;
  panel = await remount();
  ok(!panel.querySelector(SW) && !/background display/.test(panel.textContent),
     "an older preload without the whole cuBackground* bridge gets no row");
  window.cdbExtra.cuBackgroundProbe = savedProbe;

  // The downstream Windows build: the main side answers "Linux only". The
  // whole Computer Use entry is absent there (the "windows" fixture pins the
  // nav to Models alone); the row must still hide itself on that answer.
  window.__cubgState = { ok: false, error: "Computer Use on a background display is Linux only" };
  panel = await remount();
  ok(!panel.querySelector(SW) && !/background display/.test(panel.textContent),
     "a 'Linux only' read hides the row");

  // Locked by the hand-edited .jsonc: switch disabled, page read-only.
  window.__cubgState = Object.assign({}, base, { enabled: true, lockedByJsonc: true, source: "jsonc",
    config: { enabled: true, kind: "x11", display: ":99" }, path: "/home/u/.config/Claude/claude-desktop-extra.jsonc" });
  panel = await remount();
  sw = panel.querySelector(SW);
  ok(!!sw && sw.disabled && sw.getAttribute("aria-checked") === "true", "locked: the switch shows on and is disabled");
  ok(!!sw && /set in claude-desktop-extra\.jsonc$/.test(sw.closest(".cdbx-row").querySelector(".cdbx-state").textContent),
     "locked: the state line names the file: " + (sw ? sw.closest(".cdbx-row").querySelector(".cdbx-state").textContent : ""));
  let page = await openSetup(panel);
  ok(!!page, "Set up opens the setup page in the same panel");
  if (page) {
    ok(!!page.querySelector(".cdbx-cubg-locked") && /read-only/.test(page.querySelector(".cdbx-cubg-locked").textContent),
       "locked: the page says it is read-only and why");
    const lp = page.querySelector(".cdbx-cubg-locked .cdbx-pathlink");
    ok(!!lp && lp.textContent.endsWith("claude-desktop-extra.jsonc"), "locked: and links the .jsonc");
    const picks = page.querySelectorAll(".cdbx-cubg-select");
    ok(picks.length === 5 && Array.prototype.every.call(picks, function (b) { return b.disabled; }),
       "locked: every Select is disabled (" + picks.length + ")");
    ok(!Array.prototype.some.call(page.querySelectorAll(".cdbx-btn"), function (b) { return b.textContent === "Turn off"; }),
       "locked: no Turn off button");
  }

  // Unlocked, nothing chosen.
  window.__cubgState = Object.assign({}, base);
  window.__cubgCalls = { set: [], thumb: [], probe: [], test: 0 };
  panel = await remount();
  page = await openSetup(panel);
  if (!page) return;
  ok(document.querySelector(".cdbx-panel .cdbx-h1").textContent.indexOf("Computer Use on a background display") === 0 &&
     !!document.querySelector(".cdbx-panel .cdbx-h1 .cdbx-exp"), "the page heading carries the badge too");
  ok(/Display 1 is your desktop/.test(document.querySelector(".cdbx-panel .cdbx-sub").textContent) &&
     /You start display 2 yourself/.test(document.querySelector(".cdbx-panel .cdbx-sub").textContent),
     "the intro explains display 1 vs display 2 and who starts it");
  const own = page.querySelector('.cdbx-cubg-cand[data-display=":0"]');
  ok(!!own && /your desktop/.test(own.textContent), "the own desktop is listed and labelled");
  ok(!!own && !own.querySelector(".cdbx-cubg-select") && !own.querySelector(".cdbx-cubg-preview"),
     "the own desktop has no Select and no preview");
  ok(window.__cubgCalls.probe.indexOf(":0") < 0, "the own desktop is never probed: " + window.__cubgCalls.probe.join(","));
  ok(window.__cubgCalls.thumb.length === 0, "opening the page takes no preview");
  const c99 = page.querySelector('.cdbx-cubg-cand[data-display=":99"]');
  ok(!!c99 && /1280x800, 1 output, supported, window manager: Xfwm4/.test(c99.textContent),
     "a candidate shows the probe: " + (c99 ? c99.querySelector(".cdbx-state").textContent : ""));
  ok(!!c99 && c99.querySelectorAll(".cdbx-cubg-restr li").length === 2, "and the restrictions as text");
  const weston = page.querySelector('.cdbx-cubg-cand[data-display="wayland-weston"]');
  ok(!!weston && weston.querySelector(".cdbx-cubg-select").disabled && /not supported/.test(weston.textContent),
     "an unsupported display cannot be selected and says why");
  ok(/Not running/.test(page.querySelector('.cdbx-cubg-cand[data-display=":97"]').textContent), "a dead socket reads Not running");
  ok(page.querySelector(".cdbx-cubg-test").disabled, "Test is disabled until a display is chosen");
  ok(/from the next Computer Use start/.test(document.querySelector(".cdbx-panel .cdbx-sub").textContent),
     "off KDE: the intro says from the next Computer Use start");

  // Remote-supplied strings (bridge errors, WM/compositor names, restriction
  // text) are text, never markup.
  const evil = page.querySelector('.cdbx-cubg-cand[data-display=":66"]');
  ok(!!evil && evil.textContent.indexOf('<img src=x onerror="window.__xss=1">bridge said no') >= 0 &&
     evil.textContent.indexOf("<scr" + "ipt>window.__xss=2</scr" + "ipt>Evil WM") >= 0 &&
     evil.textContent.indexOf('<img src=y onerror="window.__xss=3">restriction') >= 0,
     "a probe's reason, WM name and restriction show as literal text");
  ok(!!evil && !evil.querySelector("img, script, b") && window.__xss === undefined, "and create no element and run nothing");

  // Busy is busy: not "not supported", Select stays usable.
  const busyRow = page.querySelector('.cdbx-cubg-cand[data-display=":67"]');
  ok(!!busyRow && /^Busy - /.test(busyRow.querySelector(".cdbx-state").textContent) && !busyRow.querySelector(".cdbx-cubg-select").disabled &&
     !/not supported/.test(busyRow.textContent), "a busy probe reads Busy - press Refresh, Select not disabled: " + (busyRow ? busyRow.querySelector(".cdbx-state").textContent : ""));

  // Copy: the clipboard API when it works, else the text is selected.
  const firstPre = page.querySelector(".cdbx-cubg-pre");
  const firstCopy = page.querySelector(".cdbx-cubg-copy");
  const copied = [];
  Object.defineProperty(navigator, "clipboard", { configurable: true, get: function () {
    return { writeText: function (t) { copied.push(t); return Promise.resolve(); } }; } });
  firstCopy.click();
  await sleep(10);
  ok(copied.length === 1 && copied[0] === firstPre.textContent && document.querySelector(".cdbx-toast").textContent === "Copied",
     "Copy writes the exact command to the clipboard");
  Object.defineProperty(navigator, "clipboard", { configurable: true, get: function () {
    return { writeText: function () { return Promise.reject(new Error("denied")); } }; } });
  window.getSelection().removeAllRanges();
  firstCopy.click();
  await sleep(10);
  ok(window.getSelection().toString() === firstPre.textContent && /press Ctrl\+C/.test(document.querySelector(".cdbx-toast").textContent),
     "a refused clipboard selects the command instead and says so");
  Object.defineProperty(navigator, "clipboard", { configurable: true, get: function () { return undefined; } });
  window.getSelection().removeAllRanges();
  firstCopy.click();
  await sleep(10);
  ok(window.getSelection().toString() === firstPre.textContent, "no clipboard API at all: selected as well");

  // Recipes: built for what is installed.
  const recipes = page.querySelectorAll(".cdbx-cubg-recipe");
  ok(recipes.length === 5, "five recipes (" + recipes.length + ")");
  const codes = Array.prototype.map.call(page.querySelectorAll(".cdbx-cubg-pre"), function (p) { return p.textContent; });
  ok(/^Xvfb :100 /.test(codes[0] || "") && /DISPLAY=:100 xfwm4 &$/.test(codes[0] || ""),
     "the Xvfb recipe skips display numbers in use and uses the installed WM: " + JSON.stringify(codes[0]));
  ok(/WLR_BACKENDS=headless WLR_RENDERER=pixman/.test(codes[2] || ""), "the headless sway recipe");
  ok(!/Install /.test(recipes[0].textContent) && /Install Arch: xorg-server-xephyr/.test(recipes[1].textContent),
     "a missing tool names its packages, an installed one does not");
  ok(Array.prototype.every.call(recipes, function (r) { return !!r.querySelector(".cdbx-cubg-copy"); }), "every recipe has a Copy button");

  // Narrow dialog: nothing pushes the panel wider than itself.
  const pnl = document.querySelector(".cdbx-panel");
  const oldW = pnl.style.width;
  pnl.style.width = "300px";
  await sleep(10);
  ok(pnl.scrollWidth <= pnl.clientWidth + 1, "no horizontal overflow at 300 px (" + pnl.scrollWidth + " > " + pnl.clientWidth + ")");
  pnl.style.width = oldW;

  // Preview on demand.
  c99.querySelector(".cdbx-cubg-preview").click();
  await sleep(30);
  ok(window.__cubgCalls.thumb.join(",") === ":99", "Show preview takes exactly one screenshot of that display");
  ok(!!c99.querySelector(".cdbx-cubg-shot img.cdbx-cubg-img"), "and shows it");

  // Select -> the exact bridge call, then the page redraws with it chosen.
  c99.querySelector(".cdbx-cubg-select").click();
  await sleep(60);
  ok(window.__cubgCalls.set.join("|") === '{"enabled":true,"kind":"x11","display":":99"}',
     "Select calls cuBackgroundSet({enabled, kind, display}): " + window.__cubgCalls.set.join("|"));
  page = document.querySelector(".cdbx-panel .cdbx-cubg");
  const status = page && page.querySelector(".cdbx-cubg-status");
  ok(!!status && /^On - running: 1280x800/.test(status.textContent), "the status line reads the chosen display: " + (status ? status.textContent : ""));
  const test = page && page.querySelector(".cdbx-cubg-test");
  ok(!!test && !test.disabled, "Test is enabled once a display is chosen");
  if (test) {
    test.click();
    await sleep(30);
    ok(window.__cubgCalls.test === 1 && page.querySelectorAll(".cdbx-cubg-steps li").length === 3 &&
       !!page.querySelector(".cdbx-cubg-testout img"), "Test shows its three steps and the screenshot");
    ok(page.querySelectorAll(".cdbx-cubg-testout img").length === 1 && window.__xss === undefined &&
       page.querySelector(".cdbx-cubg-steps").textContent.indexOf('<img src=z onerror="window.__xss=4">') >= 0,
       "a step detail with markup shows as text");
  }

  // Not running while on: the fail-closed explanation is visible.
  window.__cubgState = Object.assign({}, base, { enabled: true, config: { enabled: true, kind: "x11", display: ":97" } });
  document.querySelector(".cdbx-cubg-refresh").click();
  await sleep(60);
  const st2 = document.querySelector(".cdbx-panel .cdbx-cubg-status");
  ok(!!st2 && /not running/.test(st2.textContent) && /refuses to act/.test(st2.textContent) && st2.classList.contains("cdbx-warn"),
     "on but not running: the status says Computer Use refuses: " + (st2 ? st2.textContent : ""));

  ok(document.querySelector(".cdbx-cubg-back").textContent === "Back to Computer Use", "the setup page's Back says where it goes");
  document.querySelector(".cdbx-cubg-back").click();
  await sleep(40);
  ok(!!document.querySelector(".cdbx-panel " + SW) && document.querySelector(".cdbx-panel .cdbx-h1").textContent === "Computer Use",
     "Back returns to the Computer Use page");
}

// Cowork (Linux) and Computer Use: two Extra entries. Pinned here: each page is
// its own part of the status block (no Back, no Details indirection), only the
// Computer Use page has the Options switches, each links to the other, every
// row word comes from the read and an
// unknown status never shows as OK, each action appears only when the read
// offers it, the pkexec actions show main's exact command and what it changes
// (in a closed "What this does") before anything runs, the actions call their
// channel with no argument and re-read afterwards, and a failed Enable shows
// the command to run instead.
// "Escape stops Computer Use": one setting, two rows - Community Features (its
// own Computer Use group) and the Computer Use page's Options,
// next to "Ask before Computer Use controls an app". Each page reads it when
// drawn, so a flip on one page shows on the other.
async function escTwoPages(featuresItem, cuItem) {
  const ESC_SW = '.cdbx-switch[aria-label="Escape stops Computer Use"]';
  const ASK_SW = '.cdbx-switch[aria-label="ask before Computer Use controls an app"]';
  const BG_SW = '.cdbx-switch[aria-label="let Computer Use work on a background display instead of your desktop"]';
  const open = async function (item) { document.getElementById("row-account").click(); await sleep(20); item.click(); await sleep(150); return document.querySelector(".cdbx-panel"); };
  const before = function (a, b) { return !!a && !!b && !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING); };
  window.__cuEscState = undefined;
  window.__cuEscCalls = [];
  let cu = await open(cuItem);
  let sw = cu.querySelector(ESC_SW);
  const row = sw && sw.closest(".cdbx-row");
  ok(!!row && row.querySelector(".cdbx-id").textContent === "Escape stops Computer Use", "Computer Use page: the Escape row is there, same title");
  ok(!!sw && sw.getAttribute("aria-checked") === "false" && /^off - /.test(row.querySelector(".cdbx-state").textContent), "  off by default");
  ok(!!sw && sw.closest("[data-cdbx-section]") && sw.closest("[data-cdbx-section]").getAttribute("data-cdbx-section") === "options" &&
     before(cu.querySelector(ASK_SW), sw) && before(sw, cu.querySelector(BG_SW)),
     "  under Computer Use -> Options, after the ask switch and before the background display");
  ok(!!row && /Applies live, from the next Computer Use task/.test(row.querySelector(".cdbx-note").textContent), "  the same note (applies live)");
  if (sw) { sw.click(); await sleep(60); }
  ok(JSON.stringify(window.__cuEscCalls) === "[true]" && sw.getAttribute("aria-checked") === "true", "  clicking it calls cuEscSet(true)");
  let cf = await open(featuresItem);
  let csw = cf.querySelector(ESC_SW);
  ok(!!csw && csw.getAttribute("aria-checked") === "true", "Community Features shows the flip made on the Computer Use page");
  if (csw) { csw.click(); await sleep(60); }
  cu = await open(cuItem);
  sw = cu.querySelector(ESC_SW);
  ok(JSON.stringify(window.__cuEscCalls) === "[true,false]" && !!sw && sw.getAttribute("aria-checked") === "false", "and the Computer Use page shows the flip made on Community Features");
  window.__cuEscState = { ok: true, enabled: true, lockedByJsonc: true };
  cu = await open(cuItem);
  sw = cu.querySelector(ESC_SW);
  ok(!!sw && sw.disabled && /set in claude-desktop-extra\.jsonc/.test(sw.closest(".cdbx-row").querySelector(".cdbx-state").textContent), "a .jsonc value locks it on the Computer Use page too");
  window.__cuEscState = { ok: false, error: "Escape stops Computer Use is Linux only" };
  cu = await open(cuItem);
  ok(!cu.querySelector(ESC_SW) && !!cu.querySelector(ASK_SW), "a 'Linux only' answer hides only this row on the Computer Use page");
  window.__cuEscState = undefined;
  window.__cuEscCalls = [];
}

// "Use wlroots-bridge on other Wayland compositors" (#400): off by default, the
// restriction note on the row, a restart note after a flip, a session note
// where the switch can never apply, the .jsonc lock and win32.
async function cuWlrRow(cuItem) {
  const SW = '.cdbx-switch[aria-label="use wlroots-bridge on other Wayland compositors"]';
  const open = async function () { document.getElementById("row-account").click(); await sleep(20); cuItem.click(); await sleep(150); return document.querySelector(".cdbx-panel"); };
  const state = function (row) { return row.querySelector(".cdbx-state").textContent; };
  window.__cuWlrState = undefined;
  window.__cuWlrCalls = [];
  let cu = await open();
  let sw = cu.querySelector(SW);
  let row = sw && sw.closest(".cdbx-row");
  ok(!!row && row.querySelector(".cdbx-id").textContent === "Use wlroots-bridge on other Wayland compositors" &&
     !!sw.closest('[data-cdbx-section="options"]'), "wlroots switch: a row under Computer Use -> Options");
  if (!row) return;
  ok(sw.getAttribute("aria-checked") === "false" && /^off - /.test(state(row)) && !sw.disabled, "  off by default");
  ok(row.querySelector(".cdbx-note").textContent === "For Wayland compositors other than sway, Hyprland, niri and Umbriel that offer the wlroots protocols (for example labwc). When the app starts, it asks wlroots-bridge whether it can serve this session and uses it if so. Otherwise Computer Use keeps its fallback (XWayland or ydotool). Not used on GNOME or KDE. Takes effect after a restart.",
     "  says whom it is for and that it needs a restart");
  const lim = row.querySelector("[data-cdbx-wlr-limits]");
  ok(!!lim && /screenshots are not filtered by app/.test(lim.textContent) && /clicks are not checked against the window under them/.test(lim.textContent) &&
     /no Escape stop key/.test(lim.textContent) && /Cloud Cowork and Dispatch are offered the computer tools on this session too/.test(lim.textContent),
     "  the row states what such a session does not get");
  ok(row.querySelector("[data-cdbx-wlr-session]").classList.contains("cdbx-hide"), "  no session note where the switch applies");
  const restart = row.querySelector(".cdbx-row-aside button:not(.cdbx-switch)");
  ok(!!restart && restart.classList.contains("cdbx-hide"), "  no Restart button before a change");
  sw.click(); await sleep(60);
  ok(JSON.stringify(window.__cuWlrCalls) === "[true]" && sw.getAttribute("aria-checked") === "true" && / - after a restart$/.test(state(row)) &&
     !restart.classList.contains("cdbx-hide"), "  on: cuWlrSet(true), a restart is pending: " + state(row));
  // "This desktop" speaks about the switch: every write reads the status again,
  // without Re-check.
  const realStatus = window.__cusState;
  const realSet = window.cdbExtra.cuWlrSet;
  const HINT = "wlroots-bridge can serve this session: switch it on under Options, then restart Claude";
  const PENDING = "The switch is now on - restart Claude to apply it";
  const desktop = function (fact) {
    window.__cusState = Object.assign({}, realStatus, { rows: Object.assign({}, realStatus.rows, { desktop: { status: "na", fact: fact, note: "" } }) });
  };
  const fact = function (panel) { const n = panel.querySelector('[data-cus="desktop"] .cdbx-cus-fact'); return n ? n.textContent : ""; };
  let answer = "ok";
  window.cdbExtra.cuWlrSet = function (enabled) {
    if (answer === "reject") { desktop("after a rejected write"); return Promise.reject(new Error("gone")); }
    if (answer === "refuse") { desktop("after a refused write"); return Promise.resolve({ ok: false, error: "locked" }); }
    desktop(enabled ? PENDING : HINT);
    return realSet(enabled);
  };
  window.__cuWlrState = undefined;
  desktop(HINT);
  cu = await open();
  sw = cu.querySelector(SW);
  ok(fact(cu) === HINT, "  status row before the change: " + fact(cu));
  sw.click(); await sleep(60);
  ok(fact(cu) === PENDING, "  switched on: the status row says a restart is pending, without Re-check: " + fact(cu));
  sw.click(); await sleep(60);
  ok(fact(cu) === HINT, "  switched off again: back to the hint: " + fact(cu));
  for (const how of ["refuse", "reject"]) {
    answer = how;
    sw.click(); await sleep(60);
    ok(fact(cu) === "after a " + (how === "refuse" ? "refused" : "rejected") + " write" && sw.getAttribute("aria-checked") === "false",
      "  a write that " + how + "s reads the status again too: " + fact(cu));
  }
  window.cdbExtra.cuWlrSet = realSet;
  window.__cusState = realStatus;
  window.__cuWlrState = { ok: true, enabled: true, lockedByJsonc: null, setting: true, eligible: false, session: "KDE Wayland" };
  cu = await open();
  sw = cu.querySelector(SW);
  row = sw.closest(".cdbx-row");
  const note = row.querySelector("[data-cdbx-wlr-session]");
  ok(!note.classList.contains("cdbx-hide") && note.textContent === "On this session (KDE Wayland) this switch has no effect: it is only for Wayland sessions other than GNOME and KDE where none of sway, Hyprland, niri or Umbriel was recognised and no background display is set. Your choice is kept." &&
     sw.getAttribute("aria-checked") === "true" && !sw.disabled, "  a session it never applies to: says so, the stored value stays and can be changed");
  sw.click(); await sleep(60);
  ok(!/after a restart$/.test(state(row)), "  there no restart is asked for");
  // The state line never promises use where the note says the switch has no effect.
  const OFF = "off - no other compositor is asked";
  const UNUSED = "on - not used on this session";
  const USED = "on - wlroots-bridge is used where it can serve the session";
  const lostFacts = { session: "sway Wayland", eligible: false, lost: { desk: "sway", name: "SWAYSOCK" } };
  for (const c of [
    ["lost state, on", Object.assign({ enabled: true, setting: true }, lostFacts), UNUSED, OFF],
    ["lost state, off", Object.assign({ enabled: false, setting: false }, lostFacts), OFF, UNUSED],
    ["GNOME, on", { enabled: true, setting: true, eligible: false, session: "GNOME Wayland" }, UNUSED, OFF],
    ["eligible, on", { enabled: true, setting: true, eligible: true, session: "labwc Wayland" }, USED, OFF + " - after a restart"],
    ["eligible unknown, on", { enabled: true, setting: null, eligible: null, session: "" }, USED, OFF]
  ]) {
    window.__cuWlrState = Object.assign({ ok: true, lockedByJsonc: null }, c[1]);
    cu = await open();
    sw = cu.querySelector(SW);
    row = sw.closest(".cdbx-row");
    ok(state(row) === c[2], "  state line, " + c[0] + ": " + state(row));
    sw.click(); await sleep(60);
    ok(state(row) === c[3], "  state line, " + c[0] + ", after a click: " + state(row));
  }
  window.__cuWlrState = { ok: true, enabled: false, lockedByJsonc: null, setting: false, eligible: false, session: "Hyprland Wayland",
    lost: { desk: "Hyprland", name: "HYPRLAND_INSTANCE_SIGNATURE" } };
  cu = await open();
  const lostNote = cu.querySelector("[data-cdbx-wlr-session]");
  ok(!lostNote.classList.contains("cdbx-hide") && lostNote.textContent === "On this session (Hyprland Wayland) this switch has no effect: the desktop is named Hyprland, but HYPRLAND_INSTANCE_SIGNATURE is not set in Claude's environment. Start Claude from inside the Hyprland session; on another compositor, the desktop has to carry its own name. Your choice is kept.",
     "  a sway / Hyprland name without its variable: the specific reason: " + lostNote.textContent);
  window.__cuWlrState = { ok: true, enabled: true, lockedByJsonc: true, setting: true, eligible: true, session: "labwc Wayland" };
  cu = await open();
  sw = cu.querySelector(SW);
  ok(sw.disabled && /set in claude-desktop-extra\.jsonc/.test(state(sw.closest(".cdbx-row"))), "  a .jsonc value locks the row");
  window.__cuWlrState = { ok: true, enabled: false, lockedByJsonc: true, setting: false, eligible: true, session: "labwc Wayland",
    broken: "claude-desktop-extra.jsonc cannot be parsed (boom) - the switch is off until it is fixed" };
  cu = await open();
  sw = cu.querySelector(SW);
  ok(sw.disabled && state(sw.closest(".cdbx-row")) === "off - claude-desktop-extra.jsonc cannot be parsed (boom) - the switch is off until it is fixed",
     "  a .jsonc that does not parse: locked, and says so: " + state(sw.closest(".cdbx-row")));
  window.__cuWlrState = { ok: false, error: "the wlroots-bridge switch is Linux only" };
  cu = await open();
  ok(!cu.querySelector(SW), "  'Linux only': no row");
  window.__cuWlrState = undefined;
  window.__cuWlrCalls = [];
}

// "Drawn cursor in the glow": Anthropic's flag 1916550538 as a row of the
// Computer Use page's Options. It must go through the very
// channels the Anthropic page uses (flagsSet(id, bool) / flagsUnset(id)),
// show the same state, delete the key when cleared, and the Anthropic page
// must show whatever was done on it - and the other way round.
async function drawnCursorRow(cuItem, flagsItem) {
  const ID = "1916550538";
  const SW = '.cdbx-switch[aria-label="Anthropic flag ' + ID + ': drawn cursor in the glow"]';
  const BG_SW = '.cdbx-switch[aria-label="let Computer Use work on a background display instead of your desktop"]';
  const AX_SW = '.cdbx-switch[aria-label="let Computer Use read app controls through the accessibility service"]';
  const real = {};
  ["flagsCatalog", "flagsRead", "flagsSet", "flagsUnset"].forEach(function (k) { real[k] = window.cdbExtra[k]; });
  const realCus = window.__cusState;
  const calls = [];
  const st = { server: {}, effective: {}, overridesJson: {}, overridesJsonc: {} };
  let catalog = [{ id: ID, note: "Computer Use glow when Claude has the pointer: default value of the glow preference (cu-glow)", valueFlag: false, warn: "" },
    { id: "1001", note: "Cowork sandbox sessions on the desktop", valueFlag: false, warn: "" }];
  window.cdbExtra.flagsCatalog = function () { return Promise.resolve({ ok: true, count: catalog.length, entries: catalog }); };
  window.cdbExtra.flagsRead = function () {
    return Promise.resolve({ ok: true, storeSeen: true, server: JSON.parse(JSON.stringify(st.server)),
      effective: JSON.parse(JSON.stringify(st.effective)), overridesJson: JSON.parse(JSON.stringify(st.overridesJson)),
      overridesJsonc: JSON.parse(JSON.stringify(st.overridesJsonc)), builtins: {},
      paths: { json: "/home/u/.config/Claude/claude-desktop-extra.json", jsonc: "/home/u/.config/Claude/claude-desktop-extra.jsonc", userData: "/home/u/.config/Claude" } });
  };
  // Same effect as the main side's writer: set stores the value, unset deletes the key.
  window.cdbExtra.flagsSet = function (id, value) { calls.push("set:" + id + ":" + typeof value + ":" + value); st.overridesJson[id] = value; return Promise.resolve({ ok: true }); };
  window.cdbExtra.flagsUnset = function (id) { calls.push("unset:" + id + ":" + arguments.length); delete st.overridesJson[id]; return Promise.resolve({ ok: true }); };
  const open = async function (item) { document.getElementById("row-account").click(); await sleep(20); item.click(); await sleep(150); return document.querySelector(".cdbx-panel"); };
  const anthropicRow = function (panel) {
    return Array.from(panel.querySelectorAll(".cdbx-list .cdbx-row")).filter(function (r) { return r.querySelector(".cdbx-id").textContent === ID; })[0] || null;
  };
  const before = function (a, b) { return !!a && !!b && !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING); };
  try {
    // --- follow Anthropic: no override, the account serves it off
    st.server[ID] = { on: false, value: false };
    st.effective[ID] = { on: false, value: false };
    window.__cusState = Object.assign({}, realCus, { screenshots: { session: "GNOME X11" } });
    let cu = await open(cuItem);
    let sw = cu.querySelector(SW);
    let row = sw && sw.closest(".cdbx-row");
    ok(!!row, "Computer Use page: the drawn-cursor row is there");
    if (!row) return;
    ok(cu.querySelector(".cdbx-h1").textContent === "Computer Use" && cu.querySelectorAll('[data-cdbx-section="options"] .cdbx-switch').length === 7,
       "  seven switches under Options with it");
    ok(!!row.closest('[data-cdbx-section="options"]') && before(cu.querySelector(AX_SW), sw) && before(cu.querySelector(BG_SW), sw),
       "  inside Options, after our own switches");
    ok(row.querySelector(".cdbx-id").textContent === "Drawn cursor in the glowAnthropic flag " + ID, "  titled, with the flag id: " + row.querySelector(".cdbx-id").textContent);
    const notes = Array.from(row.querySelectorAll(".cdbx-note")).map(function (n) { return n.textContent; }).join(" ");
    ok(/GrowthBook flag 1916550538, not a switch of this package/.test(notes) && /the glow also shows an arrow/.test(notes) && /arrow glides to each click target/.test(notes) &&
       /about half a second per click/.test(notes), "  says what it is and does");
    ok(/wherever the glow is shown: X11 with a compositing manager, and sway, Hyprland, niri, Umbriel, other compositors served by wlroots-bridge, KDE Plasma and GNOME \(Wayland\) when the bundled bridge draws the glow/.test(notes) &&
       /none on a background display, on X11 without a compositing manager, or with the glow switched off/.test(notes),
       "  says where it has an effect and where none");
    ok(/re-read on every flag load \(startup, about hourly, account changes\)/.test(notes) && /restart Claude Desktop/.test(notes) && !/applies live/i.test(notes),
       "  says when a change applies, as the flag file does");
    ok(!/\u2014/.test(row.textContent), "  no U+2014 dash");
    ok(sw.getAttribute("aria-checked") === "false" && /^off - off for your account$/.test(row.querySelector(".cdbx-state").textContent) && !row.querySelector(".cdbx-clear"),
       "  follows Anthropic by default: off for your account, no override, no clear button: " + row.querySelector(".cdbx-state").textContent);
    ok(row.querySelector(".cdbx-note.cdbx-hide") && row.querySelector("[data-cdbx-flag-session]").classList.contains("cdbx-hide"), "  no session note on an X11 session");

    // --- write through it: same channel, same payload as the Anthropic page
    sw.click();
    await sleep(60);
    ok(calls.join("|") === "set:" + ID + ":boolean:true" && sw.getAttribute("aria-checked") === "true", "  clicking forces it on: flagsSet(id, true): " + calls.join("|"));
    ok(/^on - your override \(true\), applies after a restart \(off right now\)$/.test(row.querySelector(".cdbx-state").textContent) && !!row.querySelector(".cdbx-clear"), "  state line shows the override and that the running app is still off, clear appears: " + row.querySelector(".cdbx-state").textContent);
    ok(!!row.querySelector(".cdbx-aside .cdbx-btn, .cdbx-row-aside .cdbx-btn") && !row.querySelector(".cdbx-row-aside .cdbx-btn").classList.contains("cdbx-hide"), "  Restart now is offered after a change");

    // the Anthropic page shows it
    let fl = await open(flagsItem);
    let arow = anthropicRow(fl);
    ok(!!arow && arow.querySelector(".cdbx-switch").getAttribute("aria-checked") === "true" && /your override \(true\), applies after a restart \(off right now\)/.test(arow.querySelector(".cdbx-state").textContent) && !!arow.querySelector(".cdbx-clear"),
       "the Anthropic page shows the override made on the Computer Use page, with the restart tail");

    // --- forced off from the Computer Use page
    cu = await open(cuItem);
    sw = cu.querySelector(SW);
    ok(!!sw && sw.getAttribute("aria-checked") === "true", "the Computer Use page shows the saved override when drawn again");
    sw.click();
    await sleep(60);
    ok(calls[calls.length - 1] === "set:" + ID + ":boolean:false" && sw.getAttribute("aria-checked") === "false" &&
       /^off - your override \(false\)$/.test(sw.closest(".cdbx-row").querySelector(".cdbx-state").textContent), "  clicking again forces it off (running app off too, so no tail): flagsSet(id, false)");
    fl = await open(flagsItem);
    arow = anthropicRow(fl);
    ok(!!arow && arow.querySelector(".cdbx-switch").getAttribute("aria-checked") === "false" && /your override \(false\)/.test(arow.querySelector(".cdbx-state").textContent),
       "the Anthropic page shows the forced-off state");

    // --- clear removes the key; the account's value is back on both pages
    st.server[ID] = { on: true, value: true };
    cu = await open(cuItem);
    sw = cu.querySelector(SW);
    row = sw.closest(".cdbx-row");
    const clear = row.querySelector(".cdbx-clear");
    ok(!!clear && sw.getAttribute("aria-checked") === "false", "a forced-off flag over an account that serves it on: off, clear offered");
    clear.click();
    await sleep(60);
    ok(calls[calls.length - 1] === "unset:" + ID + ":1" && !(ID in st.overridesJson), "  clear calls flagsUnset(id) and the key is gone: " + calls[calls.length - 1]);
    ok(sw.getAttribute("aria-checked") === "false" || sw.getAttribute("aria-checked") === "true", "  switch still there");
    st.effective[ID] = { on: true, value: true };
    cu = await open(cuItem);
    sw = cu.querySelector(SW);
    row = sw.closest(".cdbx-row");
    ok(sw.getAttribute("aria-checked") === "true" && /^on - on for your account$/.test(row.querySelector(".cdbx-state").textContent) && !row.querySelector(".cdbx-clear"),
       "after a re-draw it follows Anthropic again: on for your account, no clear");
    fl = await open(flagsItem);
    arow = anthropicRow(fl);
    ok(!!arow && arow.querySelector(".cdbx-switch").getAttribute("aria-checked") === "true" && /on for your account/.test(arow.querySelector(".cdbx-state").textContent) && !arow.querySelector(".cdbx-clear"),
       "the Anthropic page agrees");

    // --- an override made on the Anthropic page shows on the Computer Use page
    arow.querySelector(".cdbx-switch").click();
    await sleep(60);
    ok(calls[calls.length - 1] === "set:" + ID + ":boolean:false", "the Anthropic page writes through the same channel and payload shape: " + calls[calls.length - 1]);
    cu = await open(cuItem);
    sw = cu.querySelector(SW);
    ok(!!sw && sw.getAttribute("aria-checked") === "false" && /your override \(false\)/.test(sw.closest(".cdbx-row").querySelector(".cdbx-state").textContent) && !!sw.closest(".cdbx-row").querySelector(".cdbx-clear"),
       "the Computer Use page shows an override made on the Anthropic page");

    // --- revisit: the switch shows the SAVED override, not the running value
    async function revisit(label, running, saved) {
      st.server[ID] = { on: running, value: running };
      st.effective[ID] = { on: running, value: running };
      st.overridesJson[ID] = saved;
      const tail = running === saved ? "" : ", applies after a restart (" + (running ? "on" : "off") + " right now)";
      const want = (saved ? "on" : "off") + " - your override (" + saved + ")" + tail;
      // Computer Use page: shows the override, one click writes the opposite
      let c = await open(cuItem);
      let w = c.querySelector(SW);
      let r = w.closest(".cdbx-row");
      ok(w.getAttribute("aria-checked") === String(saved) && r.querySelector(".cdbx-state").textContent === want,
         label + ": Computer Use row shows the saved override and the tail: " + r.querySelector(".cdbx-state").textContent);
      const n = calls.length;
      w.click();
      await sleep(60);
      ok(calls.length === n + 1 && calls[n] === "set:" + ID + ":boolean:" + (!saved), label + ": one click writes the opposite: " + calls.slice(n).join("|"));
      // clearing returns to the account value
      st.overridesJson[ID] = saved;
      c = await open(cuItem);
      w = c.querySelector(SW);
      w.closest(".cdbx-row").querySelector(".cdbx-clear").click();
      await sleep(60);
      ok(!(ID in st.overridesJson) && w.getAttribute("aria-checked") === String(st.server[ID].on) &&
         /for your account$/.test(w.closest(".cdbx-row").querySelector(".cdbx-state").textContent), label + ": clear drops the key and shows the account value");
      // Anthropic page: same
      st.overridesJson[ID] = saved;
      st.effective[ID] = { on: running, value: running };
      let f = await open(flagsItem);
      let a = anthropicRow(f);
      ok(a.querySelector(".cdbx-switch").getAttribute("aria-checked") === String(saved) && a.querySelector(".cdbx-state").textContent === want.replace(/^(on|off) - /, ""),
         label + ": Anthropic page shows the saved override and the tail: " + a.querySelector(".cdbx-state").textContent);
      const m2 = calls.length;
      a.querySelector(".cdbx-switch").click();
      await sleep(60);
      ok(calls.length === m2 + 1 && calls[m2] === "set:" + ID + ":boolean:" + (!saved), label + ": Anthropic page: one click writes the opposite");
      delete st.overridesJson[ID];
    }
    await revisit("override true, running off", false, true);
    await revisit("override false, running on", true, false);
    // store not loaded: the running value is unknown, plain wording
    st.server = {}; st.effective = {}; st.overridesJson[ID] = true;
    cu = await open(cuItem);
    ok(cu.querySelector(SW).getAttribute("aria-checked") === "true" && cu.querySelector(SW).closest(".cdbx-row").querySelector(".cdbx-state").textContent === "on - your override (true)",
       "store not loaded: the switch shows the override, plain wording");
    delete st.overridesJson[ID];
    st.server[ID] = { on: false, value: false };
    st.effective[ID] = { on: false, value: false };

    // --- a hand-edited .jsonc locks it
    st.overridesJsonc[ID] = true;
    cu = await open(cuItem);
    sw = cu.querySelector(SW);
    ok(!!sw && sw.disabled && /set in claude-desktop-extra\.jsonc/.test(sw.closest(".cdbx-row").querySelector(".cdbx-state").textContent), "a flag set in the .jsonc locks the switch");
    delete st.overridesJsonc[ID];

    // --- a failed write says so and changes nothing
    window.cdbExtra.flagsSet = function () { return Promise.resolve({ ok: false, error: "cannot write x" }); };
    cu = await open(cuItem);
    sw = cu.querySelector(SW);
    const was = sw.getAttribute("aria-checked");
    sw.click();
    await sleep(60);
    ok(sw.getAttribute("aria-checked") === was && /Could not save 1916550538: cannot write x/.test((document.querySelector(".cdbx-toast") || {}).textContent || ""),
       "a refused write is toasted and the switch stays");

    // --- the session note: where no glow (or no drawn cursor) is drawn
    window.__cusState = Object.assign({}, realCus, { screenshots: { session: "KDE Wayland", kwin: true, glow: "kwin" } });
    cu = await open(cuItem);
    row = cu.querySelector(SW).closest(".cdbx-row");
    let sn = row.querySelector("[data-cdbx-flag-session]");
    ok(!sn.classList.contains("cdbx-hide") && /^This session \(KDE Wayland\) shows no drawn cursor: the KDE bridge draws its own glow, without one\.$/.test(sn.textContent) && !!cu.querySelector(SW),
       "KDE Wayland: the row stays and says its bridge's own glow has none: " + sn.textContent);
    window.__cusState = Object.assign({}, realCus, { screenshots: { session: "sway (Wayland)", glow: "none" } });
    cu = await open(cuItem);
    sn = cu.querySelector(SW).closest(".cdbx-row").querySelector("[data-cdbx-flag-session]");
    ok(!sn.classList.contains("cdbx-hide") && /^This session \(sway \(Wayland\)\) shows no drawn cursor: no glow is drawn here\.$/.test(sn.textContent),
       "a Wayland row without the overlay says no glow is drawn: " + sn.textContent);
    window.__cusState = Object.assign({}, realCus, { screenshots: { session: "sway (Wayland)", glow: "overlay" } });
    cu = await open(cuItem);
    sn = cu.querySelector(SW).closest(".cdbx-row").querySelector("[data-cdbx-flag-session]");
    ok(sn.classList.contains("cdbx-hide"), "a Wayland row whose bridge draws the overlay: no note");
    window.__cusState = Object.assign({}, realCus, { screenshots: { session: "KDE Wayland", kwin: true, glow: "overlay" } });
    cu = await open(cuItem);
    sn = cu.querySelector(SW).closest(".cdbx-row").querySelector("[data-cdbx-flag-session]");
    ok(sn.classList.contains("cdbx-hide"), "KDE Wayland whose bridge hands the glow to the overlay: no note");

    // --- the build does not know the flag: no row
    catalog = [{ id: "1001", note: "x", valueFlag: false, warn: "" }];
    cu = await open(cuItem);
    ok(!cu.querySelector(SW) && !!cu.querySelector(AX_SW), "a catalog without the flag leaves no row");
    catalog = [{ id: ID, note: "n", valueFlag: false, warn: "" }];
    window.cdbExtra.flagsRead = function () { return Promise.resolve({ ok: false, error: "Linux only" }); };
    cu = await open(cuItem);
    ok(!cu.querySelector(SW) && !!cu.querySelector(AX_SW), "a 'Linux only' answer removes only this row");
  } finally {
    Object.keys(real).forEach(function (k) { window.cdbExtra[k] = real[k]; });
    window.__cusState = realCus;
  }
}

// "Computer Use in Code sessions": one switch over two Anthropic flags, first
// under Options. Default off = no override; on = both forced true through
// flagsSet(id, true); off = flagsUnset(id). Every combination of nothing, true
// and false from the account, the .json and the .jsonc must read truthfully.
async function codeSessionsRow(cuItem, flagsItem) {
  const A = "2461748452", B = "3676943315";
  const SW = '.cdbx-switch[aria-label="let Code sessions use Computer Use"]';
  const real = {};
  ["flagsCatalog", "flagsRead", "flagsSet", "flagsUnset"].forEach(function (k) { real[k] = window.cdbExtra[k]; });
  let calls = [];
  let st, failOn, readFails;
  const cat = function (ids) { return ids.map(function (id) { return { id: id, note: "Computer Use", valueFlag: false, warn: "" }; }); };
  let catalog = cat([A, B, "1916550538"]);
  const copy = function (o) { return JSON.parse(JSON.stringify(o)); };
  const reset = function (over) {
    calls = []; failOn = {}; readFails = "";
    st = Object.assign({ seen: true, server: {}, running: null, json: {}, jsonc: {} }, over || {});
  };
  const onOff = function (m) { const o = {}; Object.keys(m).forEach(function (k) { o[k] = { on: m[k], value: m[k] }; }); return o; };
  window.cdbExtra.flagsCatalog = function () { return Promise.resolve({ ok: true, count: catalog.length, entries: catalog }); };
  window.cdbExtra.flagsRead = function () {
    calls.push("read");
    if (readFails) return Promise.resolve({ ok: false, error: readFails });
    // running: what the store has now; default = the account's own values
    return Promise.resolve({ ok: true, storeSeen: st.seen, server: onOff(st.server), effective: onOff(st.running || st.server),
      overridesJson: copy(st.json), overridesJsonc: copy(st.jsonc), builtins: {}, paths: {} });
  };
  window.cdbExtra.flagsSet = function (id, value) {
    calls.push("set:" + id + ":" + typeof value + ":" + value);
    if (failOn[id]) return failOn[id] === "throw" ? Promise.reject(new Error("ipc gone")) : Promise.resolve({ ok: false, error: failOn[id] });
    st.json[id] = value;
    return Promise.resolve({ ok: true });
  };
  window.cdbExtra.flagsUnset = function (id) {
    calls.push("unset:" + id + ":" + arguments.length);
    if (failOn[id]) return Promise.resolve({ ok: false, error: failOn[id] });
    delete st.json[id];
    return Promise.resolve({ ok: true });
  };
  const open = async function (item) { document.getElementById("row-account").click(); await sleep(10); (item || cuItem).click(); await sleep(30); return document.querySelector(".cdbx-panel"); };
  const toastText = function () { const t = document.querySelector(".cdbx-toast"); return t ? t.textContent : ""; };
  const writes = function () { return calls.filter(function (c) { return c !== "read"; }).join("|"); };
  const hid = function (n) { return !n || n.classList.contains("cdbx-hide"); };
  let sw, row;
  const grab = function (panel) { sw = panel.querySelector(SW); row = sw && sw.closest(".cdbx-row"); };
  const line = function () { return row.querySelector(".cdbx-state").textContent; };
  const clear = function () { return row.querySelector(".cdbx-clear"); };
  const restart = function () { return row.querySelector(".cdbx-row-aside .cdbx-btn"); };
  const checked = function () { return sw.getAttribute("aria-checked") === "true"; };
  const FOLLOW = "off - Code sessions follow Anthropic's rollout for your account (" + A + " off for your account, " + B + " off for your account)";
  const both = function (v) { const o = {}; o[A] = v; o[B] = v; return o; };
  const one = function (id, v) { const o = {}; o[id] = v; return o; };
  // [label, state, line, switch on, switch enabled, clear shown, restart shown, writes of a click on the switch]
  const setAll = "set:" + A + ":boolean:true|set:" + B + ":boolean:true";
  const unsetAll = "unset:" + A + ":1|unset:" + B + ":1";
  const cases = [
    ["nothing overridden, account off", { server: both(false) }, FOLLOW, false, true, false, false, setAll],
    ["nothing overridden, flags absent from the account", {}, FOLLOW, false, true, false, false, setAll],
    ["nothing overridden, one on for the account", { server: { [A]: false, [B]: true } },
      "off - Code sessions follow Anthropic's rollout for your account (" + A + " off for your account, " + B + " on for your account)", false, true, false, false, setAll],
    ["store not loaded, no override", { seen: false },
      "off - Code sessions follow Anthropic's rollout for your account (" + A + " not loaded yet, " + B + " not loaded yet)", false, true, false, false, setAll],
    ["Anthropic has both on", { server: both(true) }, "on - Anthropic has both flags on for your account", true, false, false, false, ""],
    ["both forced on, applied", { server: both(false), running: both(true), json: both(true) }, "on - your override forces both flags on", true, true, false, false, unsetAll],
    ["both forced on, not applied", { server: both(false), json: both(true) },
      "on - your override forces both flags on. Not applied yet, still off right now", true, true, false, true, unsetAll],
    ["cleared, not applied", { server: both(false), running: both(true) }, FOLLOW + ". Not applied yet, still on right now", false, true, false, true, setAll],
    ["only " + A + " forced on", { server: both(false), json: one(A, true) },
      "partly on, Code sessions need both flags: " + A + " your override (true), " + B + " off for your account", false, true, true, false, "set:" + B + ":boolean:true"],
    ["only " + B + " forced on", { server: both(false), json: one(B, true) },
      "partly on, Code sessions need both flags: " + A + " off for your account, " + B + " your override (true)", false, true, true, false, "set:" + A + ":boolean:true"],
    ["one forced on, the other on for the account", { server: { [A]: false, [B]: true }, running: both(true), json: one(A, true) },
      "on - " + A + " your override (true), " + B + " on for your account", true, true, false, false, "unset:" + A + ":1"],
    ["one forced off", { server: both(false), json: one(A, false) },
      "off - forced off: " + A + " your override (false), " + B + " off for your account", false, true, true, false, setAll],
    ["one forced off, one forced on", { server: both(false), json: { [A]: true, [B]: false } },
      "off - forced off: " + A + " your override (true), " + B + " your override (false)", false, true, true, false, "set:" + B + ":boolean:true"],
    ["both forced off over an account that has them on", { server: both(true), running: both(false), json: both(false) },
      "off - forced off: " + A + " your override (false), " + B + " your override (false)", false, true, true, false, setAll],
    ["both on in the .jsonc", { server: both(false), running: both(true), jsonc: both(true) },
      "on - locked, both flags are set in claude-desktop-extra.jsonc", true, false, false, false, ""],
    ["both on in the .jsonc, a .json leftover underneath", { server: both(false), running: both(true), jsonc: both(true), json: both(false) },
      "on - locked, both flags are set in claude-desktop-extra.jsonc", true, false, false, false, ""],
    ["one on in the .jsonc, the other not", { server: both(false), jsonc: one(A, true) },
      "partly on, Code sessions need both flags: " + A + " set to true in claude-desktop-extra.jsonc, " + B + " off for your account", false, true, false, false, "set:" + B + ":boolean:true"],
    ["one on in the .jsonc, the other forced on here", { server: both(false), running: both(true), jsonc: one(A, true), json: one(B, true) },
      "on - " + A + " set to true in claude-desktop-extra.jsonc, " + B + " your override (true)", true, true, false, false, "unset:" + B + ":1"],
    ["one on in the .jsonc, the other on for the account", { server: { [A]: false, [B]: true }, running: both(true), jsonc: one(A, true) },
      "on - " + A + " set to true in claude-desktop-extra.jsonc, " + B + " on for your account", true, false, false, false, ""],
    ["one off in the .jsonc", { server: both(false), jsonc: one(B, false) },
      "off - locked: " + A + " off for your account, " + B + " set to false in claude-desktop-extra.jsonc", false, false, false, false, ""],
    ["one off in the .jsonc, the other forced on here", { server: both(false), jsonc: one(B, false), json: one(A, true) },
      "off - locked: " + A + " your override (true), " + B + " set to false in claude-desktop-extra.jsonc", false, false, true, false, ""],
    ["both off in the .jsonc", { server: both(true), running: both(false), jsonc: both(false) },
      "off - locked: " + A + " set to false in claude-desktop-extra.jsonc, " + B + " set to false in claude-desktop-extra.jsonc", false, false, false, false, ""],
  ];
  try {
    // --- the row itself
    reset({ server: both(false) });
    let cu = await open();
    grab(cu);
    ok(!!row, "Code sessions switch: the row is on the Computer Use page");
    if (!row) return;
    const first = cu.querySelector('[data-cdbx-section="options"] .cdbx-row');
    ok(first === row && row.querySelector(".cdbx-id").textContent === "Computer Use in Code sessions", "  the first Options row, titled: " + row.querySelector(".cdbx-id").textContent);
    const notes = Array.from(row.querySelectorAll(".cdbx-note")).map(function (n) { return n.textContent; }).join(" ");
    ok(/where Anthropic has it switched on for chats only/.test(notes) && /"Computer use is not available here right now\. The user's organization may have turned it off/.test(notes), "  the note says what it does and quotes the refusal");
    ok(/two Anthropic rollout flags: 2461748452 .* and 3676943315 /.test(notes) && /Off follows Anthropic/.test(notes), "  names both flags");
    ok(/can see the screen and control the apps you approve \(any app while "Ask before Computer Use controls an app" is off\)/.test(notes) &&
       /organization's Computer use setting, the managed computerUseEnabled setting and that approval still apply/.test(notes), "  the security meaning and what still applies");
    ok(/also applies to Code sessions that are already open/.test(notes) && /Restart Claude Desktop to apply it now/.test(notes), "  when it applies");
    ok(!/\u2014/.test(row.textContent), "  no U+2014 dash");

    // --- every state: what it shows, nothing written on open, what one click writes
    for (const [label, state, want, on, enabled, clr, rst, wrote] of cases) {
      reset(copy(state));
      const jsoncBefore = JSON.stringify(st.jsonc);
      grab(await open());
      ok(line() === want && checked() === on, label + ": " + line());
      ok(sw.disabled === !enabled && !hid(clear()) === clr && !hid(restart()) === rst,
         "  switch " + (enabled ? "enabled" : "locked") + ", clear " + (clr ? "shown" : "hidden") + ", restart " + (rst ? "shown" : "hidden"));
      ok(writes() === "", "  opening the page writes nothing");
      sw.click();
      await sleep(20);
      ok(writes() === wrote, "  a click writes: " + (writes() || "nothing"));
      ok(JSON.stringify(st.jsonc) === jsoncBefore, "  the .jsonc is untouched");
      if (clr) {
        reset(copy(state));
        const mine = Object.keys(st.json).sort();
        grab(await open());
        clear().click();
        await sleep(20);
        ok(writes() === mine.map(function (id) { return "unset:" + id + ":1"; }).join("|") && !Object.keys(st.json).length && hid(clear()),
           "  clear removes the overrides and goes: " + writes());
      }
    }

    // --- on, then off, without leaving the page
    reset({ server: both(false) });
    grab(await open());
    sw.click();
    await sleep(20);
    ok(checked() && !sw.disabled && line() === "on - your override forces both flags on. Not applied yet, still off right now" && !hid(restart()) &&
       /is on - saved, restart to apply it now/.test(toastText()), "switched on: " + line() + " / " + toastText());
    const arow = Array.from((await open(flagsItem)).querySelectorAll(".cdbx-list .cdbx-row")).filter(function (r) { return r.querySelector(".cdbx-id").textContent === A; })[0];
    ok(!!arow && arow.querySelector(".cdbx-switch").getAttribute("aria-checked") === "true" && /your override \(true\)/.test(arow.querySelector(".cdbx-state").textContent),
       "  the Anthropic page shows the override");
    grab(await open());
    sw.click();
    await sleep(20);
    ok(!checked() && line() === FOLLOW && !Object.keys(st.json).length && /follow Anthropic again/.test(toastText()), "switched off: both overrides gone: " + line());
    reset({ server: both(true), running: both(true), json: both(true) });
    grab(await open());
    sw.click();
    await sleep(20);
    ok(checked() && sw.disabled && line() === "on - Anthropic has both flags on for your account" && /Your overrides are removed - Anthropic has both flags on/.test(toastText()),
       "switched off where Anthropic has both on: says it stays on: " + toastText());

    // --- a write that fails half way ends in what is really saved
    for (const how of ["cannot write x", "throw"]) {
      reset({ server: both(false) });
      grab(await open());
      calls = [];
      failOn[B] = how;
      sw.click();
      await sleep(30);
      ok(calls.join("|") === setAll + "|read" && !checked() && !sw.disabled && !hid(clear()) && /^partly on, Code sessions need both flags: 2461748452 your override \(true\)/.test(line()),
         "second write fails (" + how + "): re-read, shown as partly on: " + line());
      ok(/^Could not switch on completely - 3676943315: (cannot write x|ipc gone)/.test(toastText()), "  the toast names the flag: " + toastText());
    }
    failOn = {};
    calls = [];
    sw.click();
    await sleep(20);
    ok(writes() === "set:" + B + ":boolean:true" && checked(), "  a second click completes it");
    reset({ server: both(false) });
    grab(await open());
    failOn[A] = "cannot write x";
    sw.click();
    await sleep(30);
    ok(writes() === "set:" + A + ":boolean:true" && !checked() && line() === FOLLOW, "first write fails: the second is not tried, the row stays off");
    reset({ server: both(false), json: both(true) });
    grab(await open());
    failOn[A] = "cannot write x";
    sw.click();
    await sleep(30);
    ok(writes() === unsetAll && !checked() && /^partly on.*2461748452 your override \(true\), 3676943315 off for your account/.test(line()) &&
       /^Could not switch off completely - 2461748452: cannot write x/.test(toastText()), "switching off: the other override is still removed: " + line());
    reset({ server: both(false) });
    grab(await open());
    failOn[B] = "cannot write x";
    readFails = "gone";
    sw.click();
    await sleep(30);
    ok(!checked() && /^partly on/.test(line()) && !sw.disabled, "the re-read fails too: the row keeps what was written: " + line());

    // --- no row: a build without one of the flags, or a Linux-only refusal
    catalog = cat([A]);
    ok(!(await open()).querySelector(SW), "a catalog without one of the flags leaves no row");
    catalog = cat([A, B]);
    readFails = "Linux only";
    ok(!(await open()).querySelector(SW), "a 'Linux only' answer leaves no row");
    readFails = "store broke";
    grab(await open());
    ok(!!sw && sw.disabled && line() === "Unavailable: store broke", "another failure is shown and locks the switch");
  } finally {
    Object.keys(real).forEach(function (k) { window.cdbExtra[k] = real[k]; });
  }
}

// "Show the glow while Claude uses the computer": our switch on the Computer
// Use page, on by default, directly above the drawn-cursor row; off tells the
// drawn-cursor row it needs the glow; a session line from main's glow fact.
async function cuGlowRow(cuItem) {
  const GSW = '.cdbx-switch[aria-label="show the glow while Claude uses the computer"]';
  const DSW = '.cdbx-switch[aria-label="Anthropic flag 1916550538: drawn cursor in the glow"]';
  const AX_SW = '.cdbx-switch[aria-label="let Computer Use read app controls through the accessibility service"]';
  const realCus = window.__cusState;
  const open = async function () { document.getElementById("row-account").click(); await sleep(20); cuItem.click(); await sleep(150); return document.querySelector(".cdbx-panel"); };
  const before = function (a, b) { return !!a && !!b && !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING); };
  const toastText = function () { const t = document.querySelector(".cdbx-toast"); return t ? t.textContent : ""; };
  const real = { flagsCatalog: window.cdbExtra.flagsCatalog, flagsRead: window.cdbExtra.flagsRead };
  window.cdbExtra.flagsCatalog = function () { return Promise.resolve({ ok: true, count: 1, entries: [{ id: "1916550538", note: "n", valueFlag: false, warn: "" }] }); };
  window.cdbExtra.flagsRead = function () { return Promise.resolve({ ok: true, storeSeen: true, server: {}, effective: {}, overridesJson: {}, overridesJsonc: {}, builtins: {}, paths: {} }); };
  try {
    window.__cuGlowState = { ok: true, enabled: true, lockedByJsonc: null };
    window.__cuGlowSets = [];
    window.__cusState = Object.assign({}, realCus, { screenshots: { session: "GNOME X11", glow: "x11" } });
    let cu = await open();
    let sw = cu.querySelector(GSW);
    const row = sw && sw.closest(".cdbx-row");
    ok(!!row, "glow switch: the row is on the Computer Use page");
    if (!row) return;
    const drawn = cu.querySelector(DSW);
    const nextRow = row.closest(".cdbx-list").nextElementSibling;
    ok(!!row.closest('[data-cdbx-section="options"]') && before(cu.querySelector(AX_SW), sw) && before(sw, drawn) && !!nextRow && nextRow.contains(drawn),
       "  inside Options, directly above the drawn-cursor row");
    ok(row.querySelector(".cdbx-id").textContent === "Show the glow while Claude uses the computer", "  titled: " + row.querySelector(".cdbx-id").textContent);
    const note = row.querySelector(".cdbx-note").textContent;
    ok(/Off: no glow, rim or drawn cursor; Computer Use itself works the same/.test(note) && /Applies from the next Computer Use task/.test(note) &&
       /sway, Hyprland, niri, Umbriel, other compositors served by wlroots-bridge, KDE Plasma and GNOME \(Wayland\) show it when the bundled bridge can draw it/.test(note) &&
       /A KDE bridge without the glow overlay keeps drawing its own glow/.test(note), "  says what off does, when it applies, and the older-KDE-bridge exception");
    ok(!/\u2014/.test(row.textContent), "  no U+2014 dash");
    ok(sw.getAttribute("aria-checked") === "true" && /^on - the glow shows while Claude uses the computer$/.test(row.querySelector(".cdbx-state").textContent),
       "  on by default: " + row.querySelector(".cdbx-state").textContent);
    const gs = row.querySelector("[data-cdbx-glow-session]");
    ok(!!gs && !gs.classList.contains("cdbx-hide") && /^On this session \(GNOME X11\) Anthropic's own glow is shown/.test(gs.textContent), "  X11 session line: " + (gs && gs.textContent));
    ok(drawn.closest(".cdbx-row").querySelector("[data-cdbx-flag-session]").classList.contains("cdbx-hide"), "  glow on, X11: the drawn-cursor row has no note");
    sw.click();
    await sleep(60);
    ok(JSON.stringify(window.__cuGlowSets) === "[false]" && sw.getAttribute("aria-checked") === "false" && /^off - no glow, rim or drawn cursor$/.test(row.querySelector(".cdbx-state").textContent),
       "  clicking it writes false: " + JSON.stringify(window.__cuGlowSets));
    ok(/No glow from the next Computer Use task/.test(toastText()), "  with its toast: " + toastText());
    const dn = drawn.closest(".cdbx-row").querySelector("[data-cdbx-flag-session]");
    ok(!dn.classList.contains("cdbx-hide") && /^The drawn cursor needs the glow, which is off/.test(dn.textContent), "  the drawn-cursor row now says it needs the glow: " + dn.textContent);
    sw.click();
    await sleep(60);
    ok(dn.classList.contains("cdbx-hide") && sw.getAttribute("aria-checked") === "true", "  back on: the note goes away");
    // Drawn again with the glow off (read from main): the note is there at once.
    window.__cuGlowState = { ok: true, enabled: false, lockedByJsonc: null };
    cu = await open();
    ok(!cu.querySelector(DSW).closest(".cdbx-row").querySelector("[data-cdbx-flag-session]").classList.contains("cdbx-hide"), "  off from main: the drawn-cursor note shows when drawn");
    // Session lines.
    for (const [facts, re] of [
      [{ session: "sway (Wayland)", glow: "overlay" }, /^On this session \(sway \(Wayland\)\) the bundled bridge draws the glow\.$/],
      [{ session: "sway (Wayland)", glow: "none" }, /^On this session \(sway \(Wayland\)\) no glow is shown: the bridge for this desktop does not draw it\.$/],
      [{ session: "KDE Wayland", kwin: true, glow: "kwin" }, /^On this session \(KDE Wayland\) the KDE bridge draws its own glow while it shares the screen; this switch does not turn that one off \(a kwin-portal-bridge with the glow overlay hands it over\)\.$/],
      [{ session: "KDE Wayland", kwin: true, glow: "overlay" }, /^On this session \(KDE Wayland\) the bundled bridge draws the glow\.$/],
    ]) {
      window.__cusState = Object.assign({}, realCus, { screenshots: facts });
      cu = await open();
      const n = cu.querySelector(GSW).closest(".cdbx-row").querySelector("[data-cdbx-glow-session]");
      ok(!n.classList.contains("cdbx-hide") && re.test(n.textContent), "  session line (" + facts.glow + "): " + n.textContent);
    }
    window.__cusState = Object.assign({}, realCus, { screenshots: { session: "sway (Wayland)", glow: "unknown" } });
    cu = await open();
    ok(cu.querySelector(GSW).closest(".cdbx-row").querySelector("[data-cdbx-glow-session]").classList.contains("cdbx-hide"), "  unknown: no session line");
    // Locked by the .jsonc, and the win32 refusal.
    window.__cuGlowState = { ok: true, enabled: false, lockedByJsonc: true };
    cu = await open();
    sw = cu.querySelector(GSW);
    ok(!!sw && sw.getAttribute("aria-checked") === "false" && /set in claude-desktop-extra\.jsonc/.test(sw.closest(".cdbx-row").querySelector(".cdbx-state").textContent), "  a .jsonc false locks it off and says where");
    window.__cuGlowState = { ok: false, error: "the Computer Use glow switch is Linux only" };
    cu = await open();
    ok(!cu.querySelector(GSW) && !!cu.querySelector(AX_SW), "  a Linux-only refusal hides only this row");
  } finally {
    window.cdbExtra.flagsCatalog = real.flagsCatalog;
    window.cdbExtra.flagsRead = real.flagsRead;
    window.__cuGlowState = { ok: true, enabled: true, lockedByJsonc: null };
    window.__cusState = realCus;
  }
}

async function cusPanel(coworkItem, cuItem) {
  // The page the next remount() opens: remount(item) switches it.
  let at = coworkItem;
  async function remount(item) {
    if (item) at = item;
    document.getElementById("row-account").click();
    await sleep(20);
    at.click();
    await sleep(60);
    return document.querySelector(".cdbx-panel");
  }
  function btn(root, text) {
    return Array.prototype.filter.call(root.querySelectorAll(".cdbx-btn"), function (b) { return b.textContent === text; })[0] || null;
  }
  function row(key) { return document.querySelector('.cdbx-panel .cdbx-cus-row[data-cus="' + key + '"]'); }
  function word(key) { const r = row(key); const w = r && r.querySelector(".cdbx-cus-st"); return w ? w.textContent : ""; }
  function toastText() { const t = document.querySelector(".cdbx-toast"); return t ? t.textContent : ""; }
  function pres(root) { return Array.prototype.map.call(root.querySelectorAll(".cdbx-cubg-pre"), function (p) { return p.textContent; }); }
  function setState(rows, actions) {
    window.__cusState = { ok: true, rows: rows, actions: Object.assign({ tpmEnable: null, tpmDisable: null, restart: false,
      resetScreenSharing: false, tssCommand: null }, actions || {}) };
  }
  const okRows = window.__cusRows(
    { status: "ok", fact: "/dev/tpmrm0 accessible", note: "n" },
    { status: "ok", fact: "device keyed, computer tools offered", note: "n" });
  const PK_EN = window.__cusPkEnable;
  const PK_DIS = window.__cusPkDisable;
  const BG_SW = '.cdbx-switch[aria-label="let Computer Use work on a background display instead of your desktop"]';
  const AX_SW = '.cdbx-switch[aria-label="let Computer Use read app controls through the accessibility service"]';

  // --- Cowork (Linux): needs TPM access, the pkexec button offered
  window.__cusCalls = { read: 0, enable: 0, disable: 0, reset: 0 };
  window.__cubgState = Object.assign({}, window.__cubgBase);
  setState(window.__cusRows(), { tpmEnable: PK_EN });
  let panel = await remount();
  ok(!!panel && !!panel.querySelector(".cdbx-cus"), "the Cowork (Linux) entry opens the status block directly");
  if (!panel || !panel.querySelector(".cdbx-cus")) return;
  ok(panel.querySelector(".cdbx-h1").textContent === "Cowork (Linux)", "titled Cowork (Linux)");
  {
    const secs = Array.prototype.map.call(panel.querySelectorAll("[data-cdbx-section]"), function (n) {
      return n.getAttribute("data-cdbx-section") + ":" + n.querySelector(".cdbx-sec-t").textContent; });
    ok(secs.join("|") === "cloud:Cloud Cowork|local:Local Cowork VM",
       "two sections in order, each with its heading: " + secs.join("|"));
    // "How Cowork chooses where a task runs": closed, above the sections.
    const help = panel.querySelector("details.cdbx-cus-help");
    const firstSec = panel.querySelector("[data-cdbx-section]");
    ok(!!help && help.open === false && help.querySelector("summary").textContent === "How Cowork chooses where a task runs" &&
       !!(help.compareDocumentPosition(firstSec) & Node.DOCUMENT_POSITION_FOLLOWING),
       "a closed help block 'How Cowork chooses where a task runs' sits above the sections");
    const hl = help ? Array.prototype.map.call(help.querySelectorAll(":scope > div.cdbx-note:not(.cdbx-cus-help-links)"), function (n) { return n.textContent; }) : [];
    ok(hl.length === 5 && /^Cloud: Anthropic's cloud VM/.test(hl[0]) && /device key/.test(hl[0]) && /^Local: the VM on this computer/.test(hl[1]) &&
       /only option in 3P mode/.test(hl[1]) && /"Connected"/.test(hl[2]) && /"Only on this computer"/.test(hl[2]) &&
       /toggle \(Beta\)/.test(hl[3]) && /local folder or Space, Dispatch/.test(hl[3]) && /"Continue in cloud\.\.\."/.test(hl[3]) &&
       /"Cowork in the cloud"/.test(hl[4]) && /"Chat and Cowork unified"/.test(hl[4]) && /"Computer access"/.test(hl[4]) &&
       /"Require trusted devices"/.test(hl[4]) && hl.every(function (t) { return !/\u2014/.test(t); }),
       "1P: cloud, local, the header icon, switching and the admin settings: " + hl.length);
    const links = help ? Array.prototype.map.call(help.querySelectorAll("a.cdbx-cus-help-link"), function (a) {
      return a.textContent + "=" + a.getAttribute("href") + "|" + a.target + "|" + a.rel; }) : [];
    ok(links.join(" ; ") === [
      "Admin settings - Cowork=https://claude.ai/admin-settings/cowork|_blank|noopener noreferrer",
      "Admin settings - Capabilities=https://claude.ai/admin-settings/capabilities|_blank|noopener noreferrer",
      "docs/cowork.md=https://github.com/patrickjaja/claude-desktop-extra/blob/master/docs/cowork.md#how-cowork-chooses-cloud-or-local|_blank|noopener noreferrer"].join(" ; "),
       "three fixed links, each opening a new window: " + links.join(" ; "));
    help.open = true;
    window.__cusCalls.read--;
    btn(panel, "Re-check").click();
    await sleep(60);
    ok(help.isConnected && help.open === true, "a re-read keeps the help block and whether it is open");
    help.open = false;
  }
  {
    const inSec = function (key) { const r = row(key); const w = r && r.closest("[data-cdbx-section]"); return w ? w.getAttribute("data-cdbx-section") : null; };
    ok(inSec("tpm") === "cloud" && inSec("cloud") === "cloud" && !row("desktop"),
       "device key and cloud rows under Cloud Cowork, no This desktop row here");
    ok(!panel.querySelector(".cdbx-switch") && !/Reset screen sharing|Options/.test(panel.textContent) &&
       !/Switches you set by hand/.test(panel.textContent),
       "no Computer Use switch, no Options and no .jsonc footnote on the Cowork (Linux) page");
    ok(!!panel.querySelector('[data-cdbx-section="local"] .cdbx-cus-old'),
       "an older main side without local VM rows: one line saying so, no invented rows");
  }
  ok(!!btn(panel, "Re-check") && !panel.querySelector(".cdbx-cubg-back") && !btn(panel, "Details"),
     "it has Re-check, and no Back or Details button");
  ok(window.__cusCalls.read === 1,
     "opening it reads the status once: " + JSON.stringify(window.__cusCalls));
  ok(["tpm", "cloud"].every(function (k) { return !!row(k); }), "two rows: TPM, cloud");
  ok(row("tpm").querySelector(".cdbx-id").firstChild.textContent === "Device key (TPM)" &&
     row("cloud").querySelector(".cdbx-id").firstChild.textContent === "Cloud Cowork and Dispatch", "with their titles");
  ok(word("tpm") === "Needs action" && word("cloud") === "Needs action",
     "status words from the read: " + [word("tpm"), word("cloud")].join("|"));
  ok(row("tpm").querySelector(".cdbx-cus-fact").textContent === "present, no access for this user (root:tss 660)",
     "the fact line is the main side's");

  // --- while the single read runs: spinner + text, the 2 s note, gone after
  // resolve and after reject. setTimeout is captured, not waited for.
  {
    const realRead = window.cdbExtra.cuStatusRead;
    const readsBefore = window.__cusCalls.read;
    const realSetTimeout = window.setTimeout;
    const realClearTimeout = window.clearTimeout;
    const timers = [];
    window.setTimeout = function (fn, ms) { if (ms === 2000) { timers.push({ fn: fn, ms: ms, live: true }); return -timers.length; } return realSetTimeout.apply(window, arguments); };
    window.clearTimeout = function (id) { if (id < 0 && timers[-id - 1]) timers[-id - 1].live = false; else realClearTimeout.call(window, id); };
    const waitEl = function () { return document.querySelector(".cdbx-cus .cdbx-cus-wait"); };
    for (const outcome of ["resolve", "reject"]) {
      timers.length = 0;
      let settle;
      window.cdbExtra.cuStatusRead = function () { window.__cusCalls.read++; return new Promise(function (res, rej) { settle = outcome === "resolve" ? function () { res(window.__cusState); } : function () { rej(new Error("boom")); }; }); };
      const p = await remount();
      const w = waitEl();
      ok(!!w && !!w.querySelector(".cdbx-spin") && w.textContent === "Checking this desktop...",
         outcome + ": pending read shows a spinner and 'Checking this desktop...': " + (w && w.textContent));
      ok(!!w && w.getAttribute("role") === "status" && w.getAttribute("aria-busy") === "true", outcome + ": the wait line is role=status, aria-busy");
      ok(btn(p, "Re-check").disabled === true, outcome + ": Re-check stays disabled while pending");
      ok(timers.length === 1 && timers[0].live, outcome + ": exactly one 2 s timer armed (" + timers.length + ")");
      timers[0].fn();
      ok(waitEl().textContent === "Checking this desktop... This can take up to 8 seconds.", outcome + ": after 2 s the note is appended: " + waitEl().textContent);
      settle();
      await sleep(30);
      ok(!waitEl() && !document.querySelector(".cdbx-cus .cdbx-spin"), outcome + ": spinner gone after the read " + outcome + "s");
      ok(outcome === "resolve" ? !!row("tpm") : /The status is unavailable: boom/.test(document.querySelector(".cdbx-cus").textContent),
         outcome + ": " + (outcome === "resolve" ? "rows drawn" : "error shown"));
    }
    // The read finishing before 2 s clears the timer (no stale note later).
    timers.length = 0;
    let early;
    window.cdbExtra.cuStatusRead = function () { window.__cusCalls.read++; return new Promise(function (res) { early = function () { res(window.__cusState); }; }); };
    await remount();
    ok(timers.length === 1 && timers[0].live, "fast read: the 2 s timer is armed");
    early();
    await sleep(30);
    ok(timers[0].live === false && !waitEl(), "fast read: the timer is cleared and the spinner gone when the read finishes first");
    window.cdbExtra.cuStatusRead = realRead;
    window.setTimeout = realSetTimeout;
    window.clearTimeout = realClearTimeout;
    panel = await remount();
    window.__cusCalls.read = readsBefore;
  }

  const headsOf = function () { return Array.prototype.map.call(panel.querySelectorAll(".cdbx-sec-t"), function (n) { return n.textContent; }).join("|"); };
  const h1 = function () { return document.querySelector(".cdbx-panel .cdbx-h1").textContent; };
  const readsBeforeAsk = window.__cusCalls.read;
  ok(headsOf() === "Cloud Cowork|Local Cowork VM", "Cowork (Linux): only its two headings: " + headsOf());
  headlineContract(panel, "Cowork (Linux) page");

  // --- the links between the two pages, by click and landing section
  const cross = function (kind) { return document.querySelector('.cdbx-panel [data-cdbx-cross="' + kind + '"]'); };
  ok(!!cross("cu") && cross("cu").textContent === "Computer Use on this desktop and its switches: Settings > Extra > Computer Use." &&
     cross("cu").querySelectorAll("button.cdbx-link").length === 1, "Cowork (Linux) links to Computer Use: " + (cross("cu") ? cross("cu").textContent : "-"));
  cross("cu").querySelector(".cdbx-link").click();
  await sleep(60);
  ok(h1() === "Computer Use" && !!row("desktop") && !row("tpm"), "the link opens the Computer Use page: " + h1());
  ok(!!cross("cowork") && cross("cowork").textContent === "Device key for cloud Cowork and Dispatch: Settings > Extra > Cowork (Linux) > Cloud Cowork." &&
     cross("cowork").querySelectorAll("button.cdbx-link").length === 1, "Computer Use links to Cowork (Linux): " + (cross("cowork") ? cross("cowork").textContent : "-"));
  cross("cowork").querySelector(".cdbx-link").click();
  await sleep(60);
  ok(h1() === "Cowork (Linux)" && !!row("tpm") && !!document.activeElement.closest('[data-cdbx-section="cloud"]'),
     "the link opens Cowork (Linux) at Cloud Cowork: " + h1());

  // --- Computer Use: Status, then the one Options heading and the switches
  const readsBeforeCu = window.__cusCalls.read;
  panel = await remount(cuItem);
  ok(h1() === "Computer Use" && window.__cusCalls.read === readsBeforeCu + 1, "the Computer Use entry opens a page titled Computer Use, one status read");
  ok(!!btn(panel, "Re-check") && !panel.querySelector(".cdbx-cubg-back") && !panel.querySelector(".cdbx-cus-help"),
     "it has Re-check, no Back and no Cowork help block");
  ok(headsOf() === "Status|Options", "two headings, Status then Options: " + headsOf());
  headlineContract(panel, "Computer Use page");
  ok(!!row("desktop") && row("desktop").closest("[data-cdbx-section]").getAttribute("data-cdbx-section") === "status" &&
     row("desktop").querySelector(".cdbx-id").firstChild.textContent === "This desktop" && word("desktop") === "OK" &&
     !["tpm", "cloud", "kvm", "vsock", "vmTools", "vm"].some(row) && !panel.querySelector(".cdbx-cus-old"),
     "This desktop under Status, no Cowork row");
  {
    const titles = Array.prototype.map.call(panel.querySelectorAll('[data-cdbx-section="options"] .cdbx-row .cdbx-id'), function (n) { return n.firstChild.textContent; });
    ok(titles.join("|") === ["Ask before Computer Use controls an app", "Escape stops Computer Use", "Computer Use on a background display",
      "Use wlroots-bridge on other Wayland compositors", "Computer Use: read app controls (accessibility)", "Show the glow while Claude uses the computer"].join("|"),
       "our six switches under Options (the two flag rows join them when the flag catalog has their flags, see codeSessionsRow and drawnCursorRow): " + titles.join("|"));
    ok(/claude-desktop --diagnose/.test(panel.querySelector('[data-cdbx-section="status"] [data-cdbx-diagnose]').textContent), "Status names claude-desktop --diagnose");
    ok(/Switches you set by hand here win over this page/.test(panel.textContent), "the .jsonc footnote is on this page");
  }
  const optsHead = Array.prototype.filter.call(panel.querySelectorAll(".cdbx-sec-h"), function (h) { return h.textContent === "Options"; })[0];
  const bg = panel.querySelector(BG_SW);
  const ax = panel.querySelector(AX_SW);
  const before = function (a, b) { return !!a && !!b && !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING); };
  ok(before(row("desktop"), optsHead) && before(optsHead, bg) && before(bg, ax),
     "status rows, then Options, then the background display switch, then the read app controls switch");
  ok(!!optsHead && optsHead.closest("[data-cdbx-section]") && optsHead.closest("[data-cdbx-section]").getAttribute("data-cdbx-section") === "options" &&
     !!bg && bg.closest("[data-cdbx-section]") === optsHead.closest("[data-cdbx-section]"),
     "Options and the switches sit in one section");
  ok(!!ax && ax.closest(".cdbx-row").querySelector(".cdbx-id .cdbx-exp").textContent === "Experimental",
     "read app controls renders here with its Experimental badge");

  // --- "Ask before Computer Use controls an app": first under Options, on by
  // default, no badge; the switch writes a plain boolean. The remounts below
  // read the status again; the read count is restored after them.
  {
    const ASK_SW = '.cdbx-switch[aria-label="ask before Computer Use controls an app"]';
    let ask = panel.querySelector(ASK_SW);
    ok(!!ask && before(optsHead, ask) && before(ask, bg), "the ask switch is the first Options row, before the background display switch");
    const askRow = ask && ask.closest(".cdbx-row");
    ok(!!askRow && askRow.querySelector(".cdbx-id").textContent === "Ask before Computer Use controls an app" && !askRow.querySelector(".cdbx-exp"),
       "titled as decided, without an Experimental badge");
    ok(!!ask && ask.getAttribute("aria-checked") === "true" && /^on - Claude asks which apps it may control/.test(askRow.querySelector(".cdbx-state").textContent),
       "on by default: " + (askRow ? askRow.querySelector(".cdbx-state").textContent : "-"));
    ok(!!askRow && /approve them in a card/.test(askRow.querySelector(".cdbx-note").textContent) && /Off: every app can be controlled without asking/.test(askRow.querySelector(".cdbx-note").textContent),
       "the note says what on and off do");
    window.__cuAskSets = [];
    if (ask) { ask.click(); await sleep(60); }
    ok(JSON.stringify(window.__cuAskSets) === "[false]" && ask.getAttribute("aria-checked") === "false",
       "clicking it writes false and turns the switch off: " + JSON.stringify(window.__cuAskSets));
    ok(/Computer Use controls apps without asking/.test(toastText()), "with its toast: " + toastText());
    window.__cuAskState = { ok: true, enabled: false, lockedByJsonc: true };
    panel = await remount();
    ask = panel.querySelector(ASK_SW);
    ok(!!ask && ask.getAttribute("aria-checked") === "false" && /set in claude-desktop-extra\.jsonc/.test(ask.closest(".cdbx-row").querySelector(".cdbx-state").textContent),
       "a .jsonc false locks it off and says where");
    window.__cuAskState = { ok: false, error: "Computer Use app approval is Linux only" };
    panel = await remount();
    ok(!panel.querySelector(ASK_SW) && !!panel.querySelector(BG_SW), "a Linux-only refusal (win32 main side) hides only this row");
    window.__cuAskState = { ok: true, enabled: true, lockedByJsonc: null };
  }

  // --- the screenshot status line under "This desktop", from main's facts
  {
    const shots = function () { const n = row("desktop") && row("desktop").querySelector(".cdbx-cus-shots"); return n ? n.textContent : null; };
    const cases = [
      [{ ask: true, kwin: false, filtering: "filtered", session: "X11" }, /^Screenshots show only approved apps\.$/, "filtered"],
      [{ ask: true, kwin: false, filtering: "whole", session: "GNOME Wayland" }, /^On this session \(GNOME Wayland\) screenshots show the whole screen, including apps you did not approve\.$/, "whole"],
      [{ ask: false, kwin: false, filtering: "filtered", session: "X11" }, /Ask before Computer Use controls an app is off/, "off"],
      [{ ask: true, kwin: true, filtering: "filtered", session: "KDE Wayland" }, /^Screenshots show only approved apps \(on this KDE session Claude always asks/, "filtered"],
      [{ ask: true, kwin: false, filtering: "unknown", session: "" }, /^Screenshots: unknown/, "unknown"],
      // O3: what the wlroots mask does not cover is named
      [{ ask: true, kwin: false, filtering: "filtered", gaps: ["popups", "layer_shell_top_overlay"], session: "sway" }, /^Screenshots show only approved apps\. Not covered on this desktop: popup menus, panels and overlays\.$/, "filtered"],
      // Issue #329: Hyprland's per-window capture gaps leave something out of the image
      [{ ask: true, kwin: false, filtering: "filtered", gaps: ["popups_outside_window", "xwayland_unmanaged"], session: "Hyprland" }, /^Screenshots show only approved apps\. Left out of screenshots here: an approved app's own menus where they reach past its window; XWayland menus and tooltips that cannot be matched to an approved window\.$/, "filtered"]
    ];
    for (const [facts, re, attr] of cases) {
      window.__cusState = { ok: true, rows: window.__cusRows(), actions: { tpmEnable: PK_EN }, screenshots: facts };
      panel = await remount();
      const t = shots();
      const n = row("desktop") && row("desktop").querySelector(".cdbx-cus-shots");
      ok(t !== null && re.test(t) && n.getAttribute("data-filtering") === attr,
         "status line for " + JSON.stringify(facts) + ": " + t);
    }
    window.__cusState = { ok: true, rows: window.__cusRows(), actions: { tpmEnable: PK_EN } };
    panel = await remount();
    ok(shots() === null, "an older main side (no screenshots fact) draws no line");
  }

  // --- policy restrictions at the top of the Status section (main's policy fact)
  {
    const cuHost = function () { return document.querySelector('.cdbx-panel [data-cdbx-section="status"] .cdbx-cus'); };
    const note = function () { return document.querySelector('.cdbx-panel [data-cdbx-section="status"] .cdbx-cus-policy'); };
    const items = function () { const n = note(); return n ? Array.prototype.map.call(n.querySelectorAll("li"), function (li) { return li.getAttribute("data-policy") + "=" + li.textContent; }) : []; };
    const rowNote = function () { return !!(row("desktop") && row("desktop").querySelector(".cdbx-cus-policy-row")); };
    const N = { state: "none" }, U = { state: "unknown" };
    const withPolicy = async function (policy) {
      window.__cusState = { ok: true, rows: window.__cusRows(), actions: { tpmEnable: PK_EN }, policy: policy };
      return remount();
    };
    const EVIL = "<img src=x onerror=window.__cdbPwned=1>";
    panel = await withPolicy({ allowedApps: { state: "list", count: 3, apps: ["org.gnome.Calculator", "firefox", EVIL] }, managed: N, compliance: N });
    let it = items();
    ok(!!note() && cuHost().firstChild === note() && note().classList.contains("cdbx-warn") &&
       note().querySelector(".cdbx-cus-policy-lead").textContent === "Computer Use is off on this computer:",
       "a list: one warning note, the first thing in the Status section, above This desktop");
    ok(it.length === 1 && it[0].indexOf("allowedApps=Your Claude organization allows Computer Use only for a list of apps (3 apps: org.gnome.Calculator, firefox, " + EVIL + ").") === 0 &&
       /on X11 it enforces the list per app, which this build cannot do yet/.test(it[0]) &&
       /Ask your organization's admin about the list; nothing on this computer changes it\.$/.test(it[0]),
       "list, no effect fact: the apps as given, why this build is stricter, who to ask: " + it[0]);
    panel = await withPolicy({ allowedApps: { state: "list", count: 1, apps: ["firefox"], effect: "off-cannot-enforce" }, managed: N, compliance: N });
    it = items();
    ok(it.length === 1 && /Anthropic's own build enforces that list app by app on X11, but this build cannot yet: it names apps by their desktop entry, while the list names them the way Anthropic's build does \(by program\)/.test(it[0]) &&
       /That is stricter than Anthropic's build\. Ask your organization's admin/.test(it[0]), "list on X11: off, the missing capability named: " + it[0]);
    panel = await withPolicy({ allowedApps: { state: "list", count: 1, apps: ["firefox"], effect: "off-wayland" }, managed: N, compliance: N });
    it = items();
    ok(it.length === 1 && /On a Wayland session Computer Use is off while such a list exists, the same as in Anthropic's own build\./.test(it[0]), "list on Wayland: off as Anthropic's build: " + it[0]);
    ok(!note().querySelector("img") && window.__cdbPwned === undefined, "an app id with markup stays text");
    ok(rowNote(), "This desktop says Computer Use stays off while the restriction applies");
    panel = await withPolicy({ allowedApps: { state: "list", count: 25, apps: ["a", "b"] }, managed: N, compliance: N });
    ok(/\(25 apps: a, b, and 23 more\)/.test(items()[0] || ""), "more ids than sent: the rest counted: " + items()[0]);
    panel = await withPolicy({ allowedApps: { state: "unreadable" }, managed: N, compliance: N });
    it = items();
    ok(it.length === 1 && /^allowedApps=The allowed-apps list Anthropic's server sent for your organization could not be read, so Computer Use stays off, as in Anthropic's own build on every platform\. It clears by itself/.test(it[0]) &&
       /restarting Claude asks the server at once/.test(it[0]), "unreadable list: off, clears by itself, restart re-asks: " + it[0]);
    panel = await withPolicy({ allowedApps: N, managed: { state: "off" }, compliance: N });
    it = items();
    ok(it.length === 1 && /^managed=An administrator of this computer turned Computer Use off: computerUseEnabled is false in its device management settings \(on Linux \/etc\/claude-desktop\/managed-settings\.json\)\. Only an administrator of this computer can change it; restart Claude afterwards\.$/.test(it[0]),
       "managed key off: where it is set, who changes it: " + it[0]);
    panel = await withPolicy({ allowedApps: N, managed: { state: "unreadable" }, compliance: N });
    it = items();
    ok(it.length === 1 && /^managed=Claude could not read this computer's device management settings/.test(it[0]) && /Restart Claude to read them again/.test(it[0]),
       "device management unreadable: restart re-reads: " + it[0]);
    panel = await withPolicy({ allowedApps: N, managed: N, compliance: { state: "restricted" } });
    it = items();
    ok(it.length === 1 && /^compliance=Your Claude organization's compliance \(HIPAA\) settings turn Computer Use off\. Nothing on this computer changes that: ask your organization's admin\./.test(it[0]),
       "compliance restricted: who to ask: " + it[0]);
    panel = await withPolicy({ allowedApps: { state: "list", count: 1, apps: ["x"] }, managed: { state: "off" }, compliance: { state: "restricted" } });
    ok(items().map(function (t) { return t.split("=")[0]; }).join(",") === "compliance,managed,allowedApps", "several at once: one entry each, in one note: " + items().length);
    for (const [label, pol] of [["none", { allowedApps: N, managed: N, compliance: N }], ["unknown", { allowedApps: U, managed: U, compliance: U }], ["no policy fact (older main side)", undefined]]) {
      panel = await withPolicy(pol);
      ok(!note() && !rowNote() && !!row("desktop"), label + ": no note, no filler");
    }
    // Status rows after This desktop: who holds Computer Use, the SSH-host rule.
    {
      const withFacts = async function (lock, ssh) {
        window.__cusState = { ok: true, rows: window.__cusRows(), actions: { tpmEnable: PK_EN }, lock: lock,
          policy: { allowedApps: N, managed: N, compliance: N, sshCli: ssh } };
        return remount();
      };
      const fact = function (k) { const r = row(k); return r ? r.querySelector(".cdbx-cus-fact").textContent + " | " + (r.querySelector(".cdbx-note") ? r.querySelector(".cdbx-note").textContent : "") : null; };
      panel = await withFacts({ state: "held", kind: "code" }, { state: "off" });
      ok(/^A Code session is using Computer Use right now\. \| Only one session controls this computer at a time/.test(fact("lock") || "") && word("lock") === "Needs action" &&
         /restarting Claude clears it\.$/.test(fact("lock")) && !row("ssh"), "lock held by a Code session: the row, how to free it: " + fact("lock"));
      ok(row("desktop").compareDocumentPosition(row("lock")) & Node.DOCUMENT_POSITION_FOLLOWING, "the lock row follows This desktop");
      panel = await withFacts({ state: "held", kind: "session" }, { state: "off" });
      ok(/^A Claude session is using/.test(fact("lock") || ""), "held by another kind of session: " + fact("lock"));
      panel = await withFacts({ state: "free" }, { state: "off" });
      ok(!row("lock") && !row("ssh"), "free, SSH rule off: no rows");
      panel = await withFacts({ state: "unknown" }, { state: "unknown" });
      ok(word("lock") === "Unknown" && /^Could not read/.test(fact("lock") || "") && !row("ssh"), "lock unknown: an Unknown row, never fine; SSH unknown: nothing claimed");
      panel = await withFacts(undefined, { state: "on" });
      ok(!row("lock") && /^Computer Use is not available to sessions whose Claude Code runs on another computer over SSH\. \| Anthropic's server has this rule on for your account\./.test(fact("ssh") || "") &&
         word("ssh") === "Not available", "SSH rule on: the standing fact and what to do: " + fact("ssh"));
    }
    // Re-check redraws from the new read.
    panel = await withPolicy({ allowedApps: N, managed: N, compliance: N });
    ok(!note(), "before Re-check: no restriction");
    window.__cusState = Object.assign({}, window.__cusState, { policy: { allowedApps: { state: "list", count: 1, apps: ["org.kde.dolphin"] }, managed: N, compliance: N } });
    btn(panel, "Re-check").click();
    await sleep(80);
    ok(!!note() && /org\.kde\.dolphin/.test(items()[0] || ""), "after Re-check: the note appears");
    window.__cusState = Object.assign({}, window.__cusState, { policy: { allowedApps: N, managed: N, compliance: N } });
    btn(panel, "Re-check").click();
    await sleep(80);
    ok(!note() && !rowNote(), "after the next Re-check: gone again");
  }
  // Back on Cowork (Linux), with the state it opened with.
  setState(window.__cusRows(), { tpmEnable: PK_EN });
  panel = await remount(coworkItem);
  window.__cusCalls.read = readsBeforeAsk;

  const sec = row("tpm").querySelector(".cdbx-cus-sec");
  const enable = btn(row("tpm"), "Enable TPM access");
  ok(!!enable && !!sec && /active local seat/.test(sec.textContent) && /clearing it/.test(sec.textContent) &&
     /tpm2_changeauth -c lockout/.test(sec.textContent) && /docs\/computer-use\.md/.test(sec.textContent),
     "Enable TPM access is offered with the full security text and the docs reference");
  // The exact command, always visible; the rest in a closed "What this does".
  const pk = row("tpm").querySelector('.cdbx-cus-pk[data-verb="enable"]');
  ok(!!pk && pres(pk)[0] === PK_EN.command && /also run in a terminal yourself/.test(pk.querySelector(".cdbx-note").textContent),
     "the exact command main runs, copyable, and that you may run it yourself: " + (pk ? pres(pk)[0] : ""));
  const what = pk && pk.querySelector("details.cdbx-cus-what");
  ok(!!what && what.open === false && what.querySelector("summary").textContent === "What this does",
     "the rest sits in a closed What this does");
  const wp = what ? pres(what) : [];
  ok(wp.indexOf(PK_EN.link + " -> " + PK_EN.target) >= 0 && wp.indexOf(PK_EN.rule) >= 0 && wp.indexOf(PK_EN.apply) >= 0 &&
     wp.indexOf(PK_EN.undo) >= 0 && wp.indexOf(PK_EN.undoManual) >= 0,
     "What this does: the link and its target, the rule, the udev reload and trigger, the disable command and the manual undo: " + wp.join(" || ").replace(/\n/g, " / "));
  ok(!!what && /Disable TPM access/.test(what.textContent) && /without logging out/.test(what.textContent),
     "and says how to undo it and that it applies now");
  const cus = panel.querySelector(".cdbx-cus");
  ok(!btn(cus, "Disable TPM access") && !btn(cus, "Restart now") && !btn(cus, "Reset screen sharing") &&
     !row("tpm").querySelector('.cdbx-cus-pk[data-verb="disable"]') &&
     Array.prototype.every.call(panel.querySelectorAll(".cdbx-cus .cdbx-cubg-code"), function (c) { return !!c.closest(".cdbx-cus-pk"); }),
     "and nothing the read did not offer");
  ok(/claude-desktop --diagnose/.test(panel.querySelector("[data-cdbx-diagnose]").textContent), "the footer names claude-desktop --diagnose");

  window.__cusEnable = { ok: true, changed: true, message: "cdb-tpm-access: enabled (a -> b)" };
  enable.click();
  await sleep(60);
  ok(window.__cusCalls.enable === 1, "Enable calls cuStatusTpmEnable once, with no argument (" + window.__cusCalls.enable + ")");
  ok(window.__cusCalls.read === 2, "and re-reads afterwards (" + window.__cusCalls.read + ")");
  ok(/cdb-tpm-access: enabled/.test(toastText()), "the toast carries the helper's line: " + toastText());
  ok(!!cross("cu"), "a status re-read leaves the link to Computer Use in place");

  window.__cusEnable = { ok: false, code: "cancelled", error: "authentication was cancelled", command: null };
  btn(row("tpm"), "Enable TPM access").click();
  await sleep(60);
  ok(toastText() === "Not changed: authentication was cancelled", "cancelled: says nothing changed: " + toastText());
  ok(!panel.querySelector(".cdbx-cus-fail"), "cancelled: no command block");

  window.__cusEnable = { ok: false, code: "declined", error: "Enable was not confirmed", command: null };
  btn(row("tpm"), "Enable TPM access").click();
  await sleep(60);
  ok(toastText() === "Not changed: Enable TPM access was not confirmed", "declined in main's dialog: says so: " + toastText());
  ok(!panel.querySelector(".cdbx-cus-fail"), "declined: no command block");
  window.__cusEnable = { ok: false, code: "cooldown", error: "the last Enable was declined or failed - try again in 28 s", command: null };
  btn(row("tpm"), "Enable TPM access").click();
  await sleep(60);
  ok(toastText() === "Not changed: the last Enable was declined or failed - try again in 28 s", "cooldown: main's reason, verbatim: " + toastText());
  ok(!panel.querySelector(".cdbx-cus-fail"), "cooldown: no command block");

  window.__cusEnable = { ok: false, code: "no-agent", error: "no polkit authentication agent answered",
    command: "sudo /usr/lib/claude-desktop/resources/linux-udev/cdb-tpm-access enable" };
  btn(row("tpm"), "Enable TPM access").click();
  await sleep(60);
  const fail = row("tpm").querySelector(".cdbx-cus-fail");
  ok(!!fail && /no polkit authentication agent/.test(fail.textContent) &&
     pres(row("tpm")).indexOf("sudo /usr/lib/claude-desktop/resources/linux-udev/cdb-tpm-access enable") >= 0,
     "no agent: the error and the command to run instead: " + pres(row("tpm")).join("|").replace(/\n/g, " / "));
  btn(panel, "Re-check").click();
  await sleep(60);
  ok(!row("tpm").querySelector(".cdbx-cus-fail"), "Re-check clears the failure block");

  // --- an older main side: a pkexec action without the command gets the button only
  setState(window.__cusRows(), { tpmEnable: { kind: "pkexec" } });
  panel = await remount();
  ok(!!btn(row("tpm"), "Enable TPM access") && !row("tpm").querySelector(".cdbx-cus-pk"),
     "a pkexec action with no command: the button, and no invented command block");

  // --- commands instead of the button
  setState(window.__cusRows(), { tpmEnable: { kind: "command", text: "printf rule | sudo tee /etc/udev/rules.d/x", where: "here" } });
  panel = await remount();
  ok(!btn(panel, "Enable TPM access") && pres(row("tpm")).indexOf("printf rule | sudo tee /etc/udev/rules.d/x") >= 0 &&
     /in a terminal/.test(row("tpm").querySelector(".cdbx-cus-cmd").textContent) && !!row("tpm").querySelector(".cdbx-cus-sec"),
     "a command Enable: the command block (with the security sentence), no button");
  setState(window.__cusRows(), { tpmEnable: { kind: "command", text: "x", where: "host" } });
  panel = await remount();
  ok(/on the host/.test(row("tpm").querySelector(".cdbx-cus-cmd").textContent), "a container: the command says to run it on the host");
  setState(window.__cusRows(), { tpmEnable: { kind: "nixos", text: "programs.claude-desktop-extra.tpmAccess.enable = true;" } });
  panel = await remount();
  ok(/NixOS configuration/.test(row("tpm").querySelector(".cdbx-cus-cmd").textContent) &&
     row("tpm").querySelector(".cdbx-cubg-pre").textContent === "programs.claude-desktop-extra.tpmAccess.enable = true;" &&
     !btn(panel, "Enable TPM access"), "NixOS: the module option, no button");
  setState(window.__cusRows({ status: "action", fact: "rule enabled, but this session got no access", note: "n" }),
    { tssCommand: "sudo usermod -aG tss \"$USER\"" });
  panel = await remount();
  ok(row("tpm").querySelector(".cdbx-cubg-pre").textContent === "sudo usermod -aG tss \"$USER\"" && !btn(panel, "Enable TPM access"),
     "no access through the rule: the tss command");

  // --- everything OK, our link present: Disable, with its command
  window.__cusCalls.disable = 0;
  setState(okRows, { tpmDisable: PK_DIS });
  panel = await remount();
  ok(word("tpm") === "OK" && word("cloud") === "OK", "all OK when the read says so");
  const dis = btn(row("tpm"), "Disable TPM access");
  ok(!!dis && !btn(panel, "Enable TPM access") && !row("tpm").querySelector(".cdbx-cus-sec"),
     "our link: Disable TPM access, no Enable and no security sentence");
  const dpk = row("tpm").querySelector('.cdbx-cus-pk[data-verb="disable"]');
  const dwhat = dpk && dpk.querySelector("details.cdbx-cus-what");
  ok(!!dpk && pres(dpk)[0] === PK_DIS.command && !!dwhat && dwhat.open === false &&
     pres(dwhat).indexOf(PK_DIS.link) >= 0 && pres(dwhat).indexOf(PK_DIS.apply) >= 0 && /clears the access entry right away; it takes effect after restarting Claude, no relogin or reboot/.test(dwhat.textContent),
     "Disable: main's exact command, and What this does names the link it removes, the udev reload and that the access entry is cleared (restart, no relogin)");
  if (dis) { dis.click(); await sleep(60); }
  ok(window.__cusCalls.disable === 1 && toastText() === "Done: cdb-tpm-access: disabled", "Disable calls its channel once: " + toastText());
  setState(okRows, { tpmDisable: { kind: "command", text: "sudo rm -f /etc/udev/rules.d/x", where: "here" } });
  panel = await remount();
  ok(!btn(panel, "Disable TPM access") && /turn TPM access off/.test(row("tpm").querySelector(".cdbx-cus-cmd").textContent),
     "a command Disable: the command block, no button");

  // --- both actions always: the one that cannot act is greyed with its reason, its command stays
  {
    const OFF_EN = "Already enabled - the rule link is installed";
    const OFF_DIS = "Nothing to remove - no rule link from this package is installed";
    const matrix = [
      { n: "enable live, disable off (pkexec)", en: PK_EN, dis: Object.assign({}, PK_DIS, { disabled: OFF_DIS }), enOff: null, disOff: OFF_DIS, pk: true },
      { n: "enable off, disable live (pkexec)", en: Object.assign({}, PK_EN, { disabled: OFF_EN }), dis: PK_DIS, enOff: OFF_EN, disOff: null, pk: true },
      { n: "both off (pkexec, foreign file)", en: Object.assign({}, PK_EN, { disabled: "Another file is installed" }), dis: Object.assign({}, PK_DIS, { disabled: OFF_DIS }),
        enOff: "Another file is installed", disOff: OFF_DIS, pk: true }
    ];
    for (const c of matrix) {
      setState(okRows, { tpmEnable: c.en, tpmDisable: c.dis });
      panel = await remount();
      const be = btn(row("tpm"), "Enable TPM access"), bd = btn(row("tpm"), "Disable TPM access");
      ok(!!be && !!bd, c.n + ": both buttons present");
      ok(be && be.disabled === !!c.enOff && bd && bd.disabled === !!c.disOff, c.n + ": only the no-op one is greyed");
      const notes = Array.prototype.map.call(row("tpm").querySelectorAll(".cdbx-cus-off"), function (x) { return x.getAttribute("data-verb") + ":" + x.textContent; });
      ok(notes.join("|") === [c.enOff ? "enable:" + c.enOff : null, c.disOff ? "disable:" + c.disOff : null].filter(Boolean).join("|"),
         c.n + ": one-line reason for each greyed button: " + notes.join("|"));
      ok(be && bd && (!c.enOff || be.title === c.enOff) && (!c.disOff || bd.title === c.disOff), c.n + ": the reason is also the tooltip");
      ok(!!row("tpm").querySelector('.cdbx-cus-pk[data-verb="enable"] details.cdbx-cus-what') &&
         !!row("tpm").querySelector('.cdbx-cus-pk[data-verb="disable"] details.cdbx-cus-what') &&
         pres(row("tpm")).indexOf(PK_EN.command) >= 0 && pres(row("tpm")).indexOf(PK_DIS.command) >= 0,
         c.n + ": both command blocks and both What this does stay");
      window.__cusCalls.enable = 0; window.__cusCalls.disable = 0;
      if (be && be.disabled) be.click();
      if (bd && bd.disabled) bd.click();
      await sleep(40);
      ok(window.__cusCalls.enable === 0 && window.__cusCalls.disable === 0, c.n + ": a greyed button calls nothing");
    }
    // Command variants: reason line plus the command, whatever the environment.
    const variants = [
      { n: "command fallback", en: { kind: "command", text: "sudo tee-rule", where: "here", disabled: OFF_EN }, dis: { kind: "command", text: "sudo rm-rule", where: "here" } },
      { n: "NixOS", en: { kind: "nixos", text: "programs.claude-desktop-extra.tpmAccess.enable = true;", disabled: OFF_EN }, dis: { kind: "command", text: "sudo rm-rule", where: "here", disabled: OFF_DIS } },
      { n: "AppImage", en: { kind: "command", text: "sudo tee-rule", where: "here" }, dis: { kind: "command", text: "sudo rm-rule", where: "here", disabled: OFF_DIS } }
    ];
    for (const v of variants) {
      setState(okRows, { tpmEnable: v.en, tpmDisable: v.dis });
      panel = await remount();
      const ps = pres(row("tpm"));
      ok(ps.indexOf(v.en.text) >= 0 && ps.indexOf(v.dis.text) >= 0 && !btn(panel, "Enable TPM access") && !btn(panel, "Disable TPM access"),
         v.n + ": both commands shown, no buttons");
      const texts = Array.prototype.map.call(row("tpm").querySelectorAll(".cdbx-cus-off"), function (x) { return x.textContent; });
      ok(texts.join("|") === [v.en.disabled, v.dis.disabled].filter(Boolean).join("|"), v.n + ": reasons shown for the no-op ones: " + texts.join("|"));
    }
    // Needs-action row text for the leftover seat ACL stays what main sends.
    setState(window.__cusRows({ status: "action", fact: "accessible for this session - no rule installed, access ends when you log out", note: "n" }),
      { tpmEnable: PK_EN, tpmDisable: Object.assign({}, PK_DIS, { disabled: OFF_DIS }) });
    panel = await remount();
    ok(word("tpm") === "Needs action" && /access ends when you log out/.test(row("tpm").textContent) &&
       !btn(row("tpm"), "Enable TPM access").disabled && btn(row("tpm"), "Disable TPM access").disabled,
       "ACL leftover: Needs action, Enable live, Disable greyed");
  }

  // --- Restart now and Reset screen sharing
  setState(window.__cusRows({ status: "action", fact: "accessible now - restart Claude to use it", note: "n" }), { restart: true });
  panel = await remount();
  ok(!!btn(row("tpm"), "Restart now") && !!btn(row("cloud"), "Restart now"),
     "restart owed: Restart now on the TPM and cloud rows");
  panel = await remount(cuItem);
  ok(!!row("desktop") && !btn(row("desktop"), "Restart now"), "and none on the Computer Use page's This desktop");
  window.__cusCalls.reset = 0;
  setState(okRows, { resetScreenSharing: true });
  panel = await remount();
  const rs = btn(row("desktop"), "Reset screen sharing");
  ok(!!rs, "a session bridge: Reset screen sharing on the desktop row");
  if (rs) { rs.click(); await sleep(60); }
  ok(window.__cusCalls.reset === 1 && toastText() === "KWin screen sharing: forgot the remembered choice.",
     "Reset runs once and toasts the launcher's lines verbatim: " + toastText());

  // --- never a false OK
  setState({ desktop: { status: "unknown", fact: "x11-bridge doctor gave no status (timeout)", note: "n" },
    tpm: { status: "OK", fact: "spoofed", note: "n" } }, {});
  panel = await remount();
  const deskWord = word("desktop");
  panel = await remount(coworkItem);
  ok(deskWord === "Unknown" && word("tpm") === "Unknown" && word("cloud") === "Unknown",
     "unknown, unrecognised and missing statuses all render Unknown: " + [deskWord, word("tpm"), word("cloud")].join("|"));
  window.__cusState = { ok: false, error: "main.log: EACCES" };
  panel = await remount();
  ok(!panel.querySelector(".cdbx-cus-row") && /unavailable: main\.log: EACCES/.test(panel.querySelector(".cdbx-cus .cdbx-error").textContent),
     "Cowork (Linux): a failed read shows the error and no rows");
  panel = await remount(cuItem);
  ok(!panel.querySelector(".cdbx-cus-row") && /unavailable: main\.log: EACCES/.test(panel.querySelector(".cdbx-cus .cdbx-error").textContent),
     "a failed read shows the error and no rows");
  ok(!!panel.querySelector(BG_SW), "and the switches are still there");
  window.__cusState = { ok: true, rows: window.__cusRows(), actions: { tpmEnable: PK_EN } };

  // --- an older preload: no status block, the switches keep their heading
  const savedRead = window.cdbExtra.cuStatusRead;
  delete window.cdbExtra.cuStatusRead;
  panel = await remount(coworkItem);
  ok(!panel.querySelector(".cdbx-cus") && !btn(panel, "Re-check") && !!cross("cu") &&
     /does not expose the Cowork and Computer Use status bridge/.test(panel.querySelector(".cdbx-error").textContent),
     "Cowork (Linux) on an older preload: no status block, no Re-check, says why");
  panel = await remount(cuItem);
  ok(!panel.querySelector(".cdbx-cus") && !btn(panel, "Re-check") &&
     /does not expose the Cowork and Computer Use status bridge/.test(panel.querySelector(".cdbx-error").textContent),
     "an older preload: no status block, no Re-check, and says why");
  ok(!!panel.querySelector(BG_SW) && Array.prototype.some.call(panel.querySelectorAll(".cdbx-sec-t"), function (n) { return n.textContent === "Options"; }),
     "and the switches still render under Options");
  window.cdbExtra.cuStatusRead = savedRead;

  // --- Local Cowork VM: the four rows, the KVM actions, 3P ------------------
  const LOCAL = function (kvm, vsock, tools, vmr) {
    return Object.assign(window.__cusRows(), {
      kvm: kvm || { status: "ok", fact: "/dev/kvm accessible", note: "k" },
      vsock: vsock || { status: "ok", fact: "/dev/vhost-vsock accessible", note: "v" },
      vmTools: tools || { status: "ok", fact: "QEMU, OVMF and virtiofsd found", note: "t" },
      vm: vmr || { status: "na", fact: "not running", note: "m" } });
  };
  const KPK_EN = window.__cusKvmPkEnable;
  const KPK_DIS = window.__cusKvmPkDisable;
  const inLocal = function (key) { const r = row(key); return !!r && !!r.closest('[data-cdbx-section="local"]'); };
  setState(LOCAL(), {});
  panel = await remount(coworkItem);
  ok(["kvm", "vsock", "vmTools", "vm"].every(inLocal), "four local VM rows under Local Cowork VM");
  ok(row("kvm").querySelector(".cdbx-id").firstChild.textContent === "KVM (/dev/kvm)" &&
     row("vsock").querySelector(".cdbx-id").firstChild.textContent === "VM socket (/dev/vhost-vsock)" &&
     row("vmTools").querySelector(".cdbx-id").firstChild.textContent === "QEMU, OVMF and virtiofsd" &&
     row("vm").querySelector(".cdbx-id").firstChild.textContent === "Local VM", "with their titles");
  ok(!panel.querySelector('[data-cdbx-section="local"] .cdbx-cus-old'), "no 'older main side' line when the rows are there");
  // The four KVM states the main side reports.
  const kstates = [
    ["missing", { status: "na", fact: "missing - enable virtualization (VT-x / AMD-V) in the firmware settings", note: "k" }, null, "Not available"],
    ["no_permission", { status: "action", fact: "no permission (root:kvm 660)", note: "k" }, null, "Needs action"],
    ["vsock_module_missing", null, { status: "action", fact: "module not loaded (vhost_vsock)", note: "v" }, "OK"],
    ["ok", null, null, "OK"]
  ];
  for (const [n, k, v, kw] of kstates) {
    setState(LOCAL(k, v), n === "vsock_module_missing" ? { vsockCommand: "sudo modprobe vhost_vsock" } : {});
    window.__cusState.vm = { atStart: null, now: n, running: false };
    panel = await remount();
    ok(word("kvm") === kw && row("kvm").querySelector(".cdbx-cus-fact").textContent === (k ? k.fact : "/dev/kvm accessible"),
       n + ": the KVM row says " + kw + " with main's fact");
    if (n === "vsock_module_missing") {
      ok(word("vsock") === "Needs action" && pres(row("vsock")).indexOf("sudo modprobe vhost_vsock") >= 0,
         n + ": the vhost-vsock row offers the modprobe command");
    }
  }
  // Enable KVM access: button, security text, exact command, What this does.
  window.__cusCalls.kvmEnable = 0; window.__cusCalls.kvmDisable = 0;
  setState(LOCAL({ status: "action", fact: "no permission (root:kvm 660)", note: "k" }),
    { kvmEnable: KPK_EN, kvmDisable: Object.assign({}, KPK_DIS, { disabled: "Nothing to remove - no link from this package is installed" }),
      kvmGroupCommand: "sudo usermod -aG kvm \"$USER\"" });
  panel = await remount();
  const ken = btn(row("kvm"), "Enable KVM access");
  const kdis = btn(row("kvm"), "Disable KVM access");
  ok(!!ken && !ken.disabled && !!kdis && kdis.disabled, "Enable KVM access live, Disable greyed with its reason");
  ok(/only to \/dev\/kvm and \/dev\/vhost-vsock/.test(row("kvm").querySelector(".cdbx-cus-sec").textContent) &&
     /docs\/cowork\.md/.test(row("kvm").querySelector(".cdbx-cus-sec").textContent), "with the KVM security text");
  const kpk = row("kvm").querySelector('.cdbx-cus-pk[data-verb="enable"][data-access="kvm"]');
  const kwhat = kpk && kpk.querySelector("details.cdbx-cus-what");
  const kwp = kwhat ? pres(kwhat) : [];
  ok(!!kpk && pres(kpk)[0] === KPK_EN.command && /^Enable KVM access runs this command/.test(kpk.querySelector(".cdbx-note").textContent),
     "the exact KVM command main runs");
  ok(!!kwhat && kwhat.open === false && kwp.indexOf(KPK_EN.link + " -> " + KPK_EN.target) >= 0 && kwp.indexOf(KPK_EN.rule) >= 0 &&
     kwp.indexOf(KPK_EN.mlink + " -> " + KPK_EN.mtarget) >= 0 && kwp.indexOf(KPK_EN.apply) >= 0 && kwp.indexOf(KPK_EN.undo) >= 0 &&
     kwp.indexOf(KPK_EN.undoManual) >= 0 && /restart it afterwards/.test(kwhat.textContent),
     "What this does: both links, the rule, modprobe + udev, the restart note and the undo: " + kwp.join(" || ").replace(/\n/g, " / "));
  ok(pres(row("kvm")).indexOf("sudo usermod -aG kvm \"$USER\"") >= 0 && /no logind/.test(row("kvm").textContent),
     "the kvm group as the manual alternative without a local seat");
  ok(!btn(row("tpm"), "Enable KVM access") && !!row("tpm"), "the KVM actions never appear on the TPM row");
  window.__cusKvmEnable = { ok: true, changed: true, message: "cdb-kvm-access: enabled (a -> b; c -> d)" };
  const readsBeforeK = window.__cusCalls.read;
  ken.click();
  await sleep(60);
  ok(window.__cusCalls.kvmEnable === 1 && window.__cusCalls.enable === 0, "Enable calls cuStatusKvmEnable once, with no argument, not the TPM channel");
  ok(window.__cusCalls.read === readsBeforeK + 1 && /cdb-kvm-access: enabled/.test(toastText()), "then re-reads and toasts the helper's line: " + toastText());
  window.__cusKvmEnable = { ok: false, code: "declined", error: "Enable was not confirmed", command: null };
  btn(row("kvm"), "Enable KVM access").click();
  await sleep(60);
  ok(toastText() === "Not changed: Enable KVM access was not confirmed" && !panel.querySelector(".cdbx-cus-fail"), "declined: says so, no command block");
  window.__cusKvmEnable = { ok: false, code: "helper-6", error: "cdb-kvm-access: links done, but modprobe vhost_vsock failed",
    command: "sudo /usr/lib/claude-desktop/resources/linux-udev/cdb-kvm-access enable" };
  btn(row("kvm"), "Enable KVM access").click();
  await sleep(60);
  const kfail = row("kvm").querySelector(".cdbx-cus-fail");
  ok(!!kfail && /modprobe vhost_vsock failed/.test(kfail.textContent) && !row("tpm").querySelector(".cdbx-cus-fail") &&
     pres(row("kvm")).indexOf("sudo /usr/lib/claude-desktop/resources/linux-udev/cdb-kvm-access enable") >= 0,
     "a failed KVM Enable: the error and the command under the KVM row, not the TPM row");
  // Restart after access was fixed (upstream caches its probe per run).
  setState(LOCAL({ status: "action", fact: "accessible now - restart Claude so local Cowork can use it", note: "k" }), { vmRestart: true });
  panel = await remount();
  ok(!!btn(row("kvm"), "Restart now") && !btn(row("tpm"), "Restart now"), "vmRestart: Restart now on the KVM row only");
  // NixOS / command variants, and an older preload without the KVM methods.
  setState(LOCAL(), { kvmEnable: { kind: "nixos", text: "programs.claude-desktop-extra.kvmAccess.enable = true;" } });
  panel = await remount();
  ok(pres(row("kvm")).indexOf("programs.claude-desktop-extra.kvmAccess.enable = true;") >= 0 && !btn(panel, "Enable KVM access"), "NixOS: the module option, no button");
  const savedKE = window.cdbExtra.cuStatusKvmEnable;
  delete window.cdbExtra.cuStatusKvmEnable;
  setState(LOCAL(), { kvmEnable: KPK_EN });
  panel = await remount();
  ok(!btn(panel, "Enable KVM access") && pres(row("kvm")).indexOf(KPK_EN.command) >= 0 && !!row("tpm"),
     "an older preload without the KVM methods: the command to run, no button, the rest of the page intact");
  window.cdbExtra.cuStatusKvmEnable = savedKE;
  // 3P: main marks the device key and cloud rows; nothing TPM is offered.
  setState(LOCAL(), {});
  window.__cusState.mode = "3p";
  window.__cusState.rows.tpm = { status: "na", fact: "Not used in 3P mode", note: "n" };
  window.__cusState.rows.cloud = { status: "na", fact: "Not used in 3P mode", note: "n" };
  panel = await remount();
  ok(word("tpm") === "Not available" && row("tpm").querySelector(".cdbx-cus-fact").textContent === "Not used in 3P mode" &&
     row("cloud").querySelector(".cdbx-cus-fact").textContent === "Not used in 3P mode" && !btn(panel, "Enable TPM access") &&
     word("kvm") === "OK", "3P: Not used in 3P mode on the cloud section, the local VM section live");
  {
    const help = panel.querySelector("details.cdbx-cus-help");
    const hl = help ? Array.prototype.map.call(help.querySelectorAll(":scope > div.cdbx-note:not(.cdbx-cus-help-links)"), function (n) { return n.textContent; }) : [];
    const links = help ? Array.prototype.map.call(help.querySelectorAll("a"), function (a) { return a.getAttribute("href"); }) : [];
    ok(hl.length === 2 && /^Local: the VM on this computer/.test(hl[0]) && hl[1] === "Cloud Cowork is not available in 3P mode." &&
       links.length === 1 && /docs\/cowork\.md#how-cowork-chooses-cloud-or-local$/.test(links[0]) && !/admin-settings/.test(help.textContent + links.join()),
       "3P help: the local line, cloud not available, no admin links: " + hl.join(" | ") + " / " + links.join());
  }
  window.__cusState = { ok: true, rows: window.__cusRows(), actions: { tpmEnable: PK_EN } };
}

// The deep link (window.__cdbExtraOpen, used by the Cowork header icon): with
// the settings dialog mounted it opens the asked page (Cowork (Linux) or Computer Use) at the asked section;
// without it, it asks main to navigate (cdb-extra:open-settings) and the next
// mount within 10 s finishes the job; a stale pending entry is dropped; a
// failed navigation says where to go by hand.
async function settingsSearchPanel(items) {
  const sIn = document.querySelector('input[data-settings-search]');
  ok(!!sIn, "search: settings search input is present in dialog");
  if (!sIn) return;

  // Mount a simulated upstream Base UI Popover (exact structure of SettingsNavSearch):
  // <p role="status" class="sr-only"> + <div id="up-search-lb" tabindex="-1">.
  const pop = document.createElement("div");
  pop.id = "up-search-pop";
  const stP = document.createElement("p");
  stP.setAttribute("role", "status");
  stP.className = "sr-only";
  const lb = document.createElement("div");
  lb.id = "up-search-lb";
  lb.setAttribute("tabindex", "-1");
  pop.appendChild(stP);
  pop.appendChild(lb);
  document.body.appendChild(pop);

  function setUpstreamEmpty() {
    sIn.removeAttribute("aria-controls");
    sIn.setAttribute("aria-expanded", "false");
    lb.removeAttribute("role");
    Array.from(lb.children).forEach(function (c) {
      if (!c.classList.contains("cdbx-sr-wrap")) c.remove();
    });
    const em = document.createElement("div");
    em.className = "up-empty";
    em.textContent = "No matching settings";
    lb.insertBefore(em, lb.firstChild);
    return em;
  }

  function setUpstreamHits(labels) {
    sIn.setAttribute("aria-controls", lb.id);
    sIn.setAttribute("aria-expanded", "true");
    lb.setAttribute("role", "listbox");
    Array.from(lb.children).forEach(function (c) {
      if (!c.classList.contains("cdbx-sr-wrap")) c.remove();
    });
    labels.forEach(function (lbl, i) {
      const b = document.createElement("button");
      b.type = "button";
      b.setAttribute("role", "option");
      b.className = "up-opt";
      if (i === 0) b.setAttribute("data-highlighted", "");
      b.textContent = lbl;
      lb.insertBefore(b, lb.querySelector(".cdbx-sr-wrap"));
    });
  }

  async function typeQuery(q) {
    sIn.focus();
    sIn.value = q;
    sIn.dispatchEvent(new Event("input", { bubbles: true }));
    await sleep(30);
  }

  // 1. Upstream has 0 matches (no aria-controls!) + Extra matches "jira".
  const em1 = setUpstreamEmpty();
  await typeQuery("jira");
  const wrap1 = lb.querySelector(".cdbx-sr-wrap");
  ok(!!wrap1 && wrap1.classList.contains("cdbx-sr-solo"),
     "search: Extra solo results render when upstream has no matches (no aria-controls)");
  ok(em1.style.display === "none" && em1.isConnected,
     "search: upstream empty state is hidden (not removed) when Extra has matches");
  const opts1 = wrap1 ? Array.from(wrap1.querySelectorAll(".cdbx-sr-opt")) : [];
  ok(opts1.length >= 1 && /Jira issue tracker/i.test(opts1[0].textContent),
     "search: 'jira' matches Jira issue tracker (" + (opts1[0] ? opts1[0].textContent : "none") + ")");
  ok(opts1[0] && opts1[0].hasAttribute("data-highlighted"),
     "search: first solo Extra result is highlighted for Enter");

  // Press Enter -> opens Community Features, flashes Jira row, clears search input.
  sIn.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
  await sleep(60);
  ok(sIn.value === "", "search: activating an Extra result clears the search input");
  const pJira = document.querySelector(".cdbx-panel");
  ok(!!pJira && pJira.querySelector(".cdbx-h1").textContent === "Community Features",
     "search: Enter on Jira result opens Community Features");
  const jiraFlashed = pJira && Array.from(pJira.querySelectorAll(".cdbx-row.cdbx-flash .cdbx-id"))
    .some(function (n) { return /Jira issue tracker/.test(n.textContent); });
  ok(!!jiraFlashed, "search: Jira issue tracker row is highlighted with .cdbx-flash");

  // 2. Both upstream and Extra match "theme": Extra appends below upstream without solo class.
  setUpstreamHits(["Appearance"]);
  await typeQuery("theme");
  const wrap2 = lb.querySelector(".cdbx-sr-wrap");
  ok(!!wrap2 && !wrap2.classList.contains("cdbx-sr-solo"),
     "search: Extra results append below upstream results without solo class");
  ok(lb.querySelectorAll(".up-opt").length === 1, "search: upstream options are preserved untouched");
  // ArrowDown from the last upstream item moves highlight into Extra.
  sIn.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }));
  await sleep(20);
  const exOpts2 = wrap2 ? Array.from(wrap2.querySelectorAll(".cdbx-sr-opt")) : [];
  ok(exOpts2[0] && exOpts2[0].hasAttribute("data-highlighted"),
     "search: ArrowDown from last upstream option highlights first Extra option");
  // Clicking an upstream option while an Extra panel is open restores upstream pane.
  lb.querySelector(".up-opt").click();
  await sleep(40);
  ok(!document.querySelector(".cdbx-panel"),
     "search: clicking an upstream search option while an Extra panel is open restores upstream");

  // 3. Dynamic sources: installed theme ("nord") opens Themes pre-filtered.
  setUpstreamEmpty();
  await typeQuery("nord");
  const nordOpt = Array.from(lb.querySelectorAll(".cdbx-sr-opt"))
    .find(function (b) { return /Nord/i.test(b.textContent); });
  ok(!!nordOpt, "search: dynamic theme catalog indexes 'Nord'");
  if (nordOpt) {
    nordOpt.click();
    await sleep(80);
    const pThemes = document.querySelector(".cdbx-panel");
    const tSearch = pThemes && pThemes.querySelector("input.cdbx-search");
    ok(!!pThemes && pThemes.querySelector(".cdbx-h1").textContent === "Themes",
       "search: clicking Nord opens Themes panel");
    ok(!!tSearch && tSearch.value === "Nord",
       "search: Themes filter is pre-filled to 'Nord' (" + (tSearch ? tSearch.value : "none") + ")");
  }

  // 4. Dynamic sources: Anthropic GrowthBook flag opens Flags pre-filtered.
  const firstFlag = window.__flagCatalog && window.__flagCatalog[0];
  if (firstFlag) {
    setUpstreamEmpty();
    await typeQuery(firstFlag.id);
    const flagOpt = Array.from(lb.querySelectorAll(".cdbx-sr-opt"))
      .find(function (b) { return b.textContent.indexOf(firstFlag.id) >= 0; });
    ok(!!flagOpt, "search: dynamic flag catalog indexes " + firstFlag.id);
    if (flagOpt) {
      flagOpt.click();
      await sleep(80);
      const pFlags = document.querySelector(".cdbx-panel");
      const fSearch = pFlags && pFlags.querySelector("input.cdbx-search");
      ok(!!pFlags && pFlags.querySelector(".cdbx-h1").textContent === "Anthropic Features",
         "search: clicking flag result opens Anthropic Features");
      ok(!!fSearch && fSearch.value === firstFlag.id,
         "search: Anthropic Features filter is pre-filled to " + firstFlag.id);
    }
  }

  // 5. Dynamic sources: Deployment key opens Deployment pre-filtered with all providers checked.
  setUpstreamEmpty();
  await typeQuery("inferenceProvider");
  const depOpt = Array.from(lb.querySelectorAll(".cdbx-sr-opt"))
    .find(function (b) { return b.getAttribute("data-cdbx-sr-kind") === "deploy"; });
  ok(!!depOpt, "search: dynamic deployment keys index 'inferenceProvider'");
  if (depOpt) {
    depOpt.click();
    await sleep(80);
    const pDep = document.querySelector(".cdbx-panel");
    const dSearch = pDep && pDep.querySelector("input.cdbx-search");
    ok(!!pDep && pDep.querySelector(".cdbx-h1").textContent === "Deployment",
       "search: clicking deployment key opens Deployment panel");
    ok(!!dSearch && dSearch.value === "inferenceProvider",
       "search: Deployment filter is pre-filled to 'inferenceProvider'");
  }

  // Cowork and Computer Use rows land on their own page.
  for (const [q, kind, title, want] of [["vhost-vsock", "cowork", "Local Cowork VM", "Cowork (Linux)"],
    ["Show the glow while", "cu", "Show the glow while Claude uses the computer", "Computer Use"]]) {
    setUpstreamEmpty();
    await typeQuery(q);
    const opt = Array.from(lb.querySelectorAll(".cdbx-sr-opt")).find(function (b) {
      return b.getAttribute("data-cdbx-sr-kind") === kind && b.textContent.indexOf(title) >= 0; });
    ok(!!opt, "search: '" + q + "' finds " + title + " under " + want);
    if (!opt) continue;
    opt.click();
    await sleep(80);
    const pg = document.querySelector(".cdbx-panel");
    ok(!!pg && pg.querySelector(".cdbx-h1").textContent === want, "search: it opens " + want);
    if (kind === "cu") {
      ok(!!pg && Array.from(pg.querySelectorAll(".cdbx-row.cdbx-flash .cdbx-id")).some(function (n) { return n.textContent.indexOf(title) === 0; }),
         "search: and flashes the " + title + " row");
    }
  }

  // 6. No-match query restores upstream empty state cleanly.
  const emNone = setUpstreamEmpty();
  await typeQuery("zzzz_no_such_setting_xyz");
  ok(!lb.querySelector(".cdbx-sr-wrap"), "search: non-matching query injects no Extra wrapper");
  ok(emNone.style.display !== "none", "search: upstream empty state stays visible when Extra also has 0 matches");

  // 7. Drift guard: every .cdbx-id rendered on Community Features is searchable.
  items[1].click();
  await sleep(60);
  const featIds = Array.from(document.querySelectorAll(".cdbx-panel .cdbx-id"))
    .map(function (n) { return (n.firstChild ? n.firstChild.textContent : n.textContent).trim(); })
    .filter(Boolean);
  let missingFeat = [];
  for (let fi = 0; fi < featIds.length; fi++) {
    setUpstreamEmpty();
    await typeQuery(featIds[fi]);
    const hit = Array.from(lb.querySelectorAll(".cdbx-sr-opt")).some(function (b) {
      return b.textContent.toLowerCase().indexOf(featIds[fi].toLowerCase()) >= 0;
    });
    if (!hit) missingFeat.push(featIds[fi]);
  }
  ok(missingFeat.length === 0,
     "search: every Community Features row is searchable (missing: " + missingFeat.join(", ") + ")");

  // 8. What a person refused in a Code session types leads to the switch.
  for (const q of ["not available here right now", "code tab", "code session", "rollout"]) {
    setUpstreamEmpty();
    await typeQuery(q);
    const hit = Array.from(lb.querySelectorAll('.cdbx-sr-opt[data-cdbx-sr-kind="cu"]'))
      .some(function (b) { return /Computer Use in Code sessions/.test(b.textContent); });
    ok(hit, "search: '" + q + "' finds Computer Use in Code sessions");
  }

  // Cleanup
  await typeQuery("");
  pop.remove();
  document.getElementById("row-account").click();
  await sleep(30);
}

async function deepLink() {
  function toastText() { const t = document.querySelector(".cdbx-toast"); return t ? t.textContent : ""; }
  function h1() { const n = document.querySelector(".cdbx-panel .cdbx-h1"); return n ? n.textContent : ""; }
  function focusedSection() {
    const a = document.activeElement;
    const w = a && a.closest ? a.closest("[data-cdbx-section]") : null;
    return a && a.classList && a.classList.contains("cdbx-sec-h") && w ? w.getAttribute("data-cdbx-section") : null;
  }
  ok(typeof window.__cdbExtraOpen === "function", "the page defines window.__cdbExtraOpen");
  if (typeof window.__cdbExtraOpen !== "function") return;
  window.__cusState = { ok: true, rows: window.__cusRows(), actions: { tpmEnable: window.__cusPkEnable } };
  window.__openCalls = 0;
  window.cdbExtra.extraOpenSettings = function () { window.__openCalls += arguments.length ? 100 : 1; return Promise.resolve(window.__openAnswer || { ok: true }); };

  // mounted: opens at once, scrolled to the section, its heading focused
  document.getElementById("row-account").click();
  await sleep(20);
  let r = window.__cdbExtraOpen("cowork", "local");
  await sleep(60);
  ok(r === true && h1() === "Cowork (Linux)" && focusedSection() === "local" && window.__openCalls === 0,
     "mounted: opens Cowork (Linux) at the Local Cowork VM section without asking main: " + [r, h1(), focusedSection(), window.__openCalls].join("|"));
  r = window.__cdbExtraOpen("cowork", "cloud");
  await sleep(60);
  ok(r === true && focusedSection() === "cloud", "and at the Cloud Cowork section: " + focusedSection());
  r = window.__cdbExtraOpen("cowork", "<img src=x>");
  await sleep(60);
  ok(r === true && h1() === "Cowork (Linux)" && focusedSection() === null, "an unknown section opens the page at the top");
  r = window.__cdbExtraOpen("cu", "options");
  await sleep(60);
  ok(r === true && h1() === "Computer Use" && focusedSection() === "options" && window.__openCalls === 0, "cu opens Computer Use at Options: " + [h1(), focusedSection()].join("|"));
  r = window.__cdbExtraOpen("cu");
  await sleep(60);
  ok(r === true && h1() === "Computer Use" && focusedSection() === null, "cu with no section opens the page at the top");
  r = window.__cdbExtraOpen("cu", "cloud");
  await sleep(60);
  ok(r === true && h1() === "Computer Use" && focusedSection() === null, "a section of the other page is ignored");
  ok(window.__cdbExtraOpen("nope", "cu") === false && window.__cdbExtraOpen("", "") === false, "an unknown kind is refused");

  // not mounted: main navigates, the next mount opens the section. Upstream
  // renders a NEW dialog each time settings opens: a clean clone stands in.
  document.getElementById("row-account").click();
  await sleep(20);
  let dlg = document.querySelector('[role="dialog"]');
  const host = dlg.parentNode;
  const blank = dlg.cloneNode(true);
  Array.prototype.forEach.call(blank.querySelectorAll(".cdbx-group,.cdbx-item,.cdbx-panel"), function (n) { n.remove(); });
  function close() { const d = document.querySelector('[role="dialog"]'); if (d) d.remove(); }
  function mount() { host.appendChild(blank.cloneNode(true)); }
  close();
  await sleep(40);
  window.cdbExtra.extraOpenSettings = function () {
    window.__openCalls += arguments.length ? 100 : 1;
    mount(); // what upstream's settings route does: a settings dialog mounts
    return Promise.resolve({ ok: true });
  };
  r = window.__cdbExtraOpen("cowork", "cloud");
  await sleep(400);
  ok(r === true && window.__openCalls === 1 && h1() === "Cowork (Linux)" && focusedSection() === "cloud" && window.__cdbExtraPending === null,
     "not mounted, cowork: the mount opens Cowork (Linux) at Cloud Cowork: " + [window.__openCalls, h1(), focusedSection()].join("|"));
  close();
  await sleep(40);
  window.__openCalls = 0;
  r = window.__cdbExtraOpen("cu", "status");
  ok(r === true && !!window.__cdbExtraPending && window.__cdbExtraPending.kind === "cu" && window.__cdbExtraPending.section === "status",
     "not mounted: a pending entry is queued");
  await sleep(400);
  ok(window.__openCalls === 1 && h1() === "Computer Use" && focusedSection() === "status" && window.__cdbExtraPending === null,
     "main is asked once with no argument; the mount opens Computer Use at Status and clears the entry: " +
     [window.__openCalls, h1(), focusedSection()].join("|"));

  // a stale pending entry is dropped on the next mount
  close();
  await sleep(40);
  window.__cdbExtraPending = { kind: "cowork", section: "local", at: Date.now() - 20000 };
  mount();
  await sleep(400);
  ok(!!document.querySelector(".cdbx-item") && !document.querySelector(".cdbx-panel") && window.__cdbExtraPending === null,
     "a pending entry older than 10 s is ignored and cleared");

  // navigation unavailable: toast the manual path, clear the entry
  close();
  await sleep(40);
  window.cdbExtra.extraOpenSettings = function () { return Promise.resolve({ ok: false, error: "settings navigation unavailable" }); };
  r = window.__cdbExtraOpen("cowork", "local");
  await sleep(60);
  ok(r === true && toastText() === "Open Settings -> Extra -> Cowork (Linux)" && window.__cdbExtraPending === null,
     "navigation unavailable: the manual path as a toast: " + toastText());
  delete window.cdbExtra.extraOpenSettings;
  ok(window.__cdbExtraOpen("cu") === false && toastText() === "Open Settings -> Extra -> Computer Use", "the manual path names Computer Use for cu: " + toastText());
  ok(window.__cdbExtraOpen("cowork", "local") === false && toastText() === "Open Settings -> Extra -> Cowork (Linux)",
     "an older preload without the bridge method: false, and the manual path");
  mount();
  await sleep(300);
}

async function modelsPanel(modelsItem) {
  window.__cmConfig = { ok: true, enabled: true, configured: true, lockedByJsonc: false, source: "default",
    surfaces: ["ccd", "code"], models: 2, webSearch: "claude-deepseek-flash", webSearchLocked: false,
    smallFastModel: "", smallFastModelLocked: false,
    searchConflict: "gw-model is marked without the web search tool. Pick a web-search model to search from any session.",
    subagentModel: "", subagentModelLocked: false, announce: true, announceLocked: false,
    announceText: "Custom models available in this app (claude-desktop-extra), served by the user's own providers: claude-deepseek-flash[1m] (DeepSeek Flash, deepseek; sub-agent type deepseek-flash).",
    anthropicModels: [{ id: "claude-opus-5", name: "Opus 5" }, { id: "claude-haiku-4-5-20251001", name: "Haiku 4.5" }],
    presets: [
      { id: "deepseek", label: "DeepSeek", baseUrl: "https://api.deepseek.com/anthropic", keyHint: "sk-...",
        modelsUrl: "https://api.deepseek.com/v1/models", effort: ["low", "high", "max"], context: "1m" },
      { id: "opencode", label: "OpenCode Console (Zen)", baseUrl: "https://opencode.ai/inference/anthropic", keyHint: "oc_sk_...",
        modelsUrl: "https://opencode.ai/inference/v1/models", sessionHeader: "x-opencode-session",
        userAgent: "claude-desktop-extra/1.0", stripBillingHeader: true },
      { id: "opencode-go", label: "OpenCode Go", baseUrl: "https://opencode.ai/inference/go/anthropic", keyHint: "oc_sk_...",
        modelsUrl: "https://opencode.ai/inference/go/v1/models", sessionHeader: "x-opencode-session",
        userAgent: "claude-desktop-extra/1.0", stripBillingHeader: true }
    ],
    paths: { json: "/home/u/.config/Claude/claude-desktop-extra.json", jsonc: "/home/u/.config/Claude/claude-desktop-extra.jsonc",
      secrets: "/home/u/.config/Claude/custom-models/secrets.json" },
    routing: { ok: true, reason: "" },
    providers: [
      { id: "deepseek", baseUrl: "https://api.deepseek.com/anthropic", locked: false, keyOk: true, keySource: "stored", preset: "deepseek", modelsUrl: "https://api.deepseek.com/v1/models", effort: ["low", "high", "max"], context: "1m",
        models: [{ id: "deepseek-flash", alias: "claude-deepseek-flash", listedAs: ["claude-deepseek-flash[1m]"], name: "DeepSeek Flash", description: "", vision: true, thinking: true, context: "1m", effort: ["low", "high", "max"], effortDefault: "max", badge: "",
          agent: true, agentName: "deepseek-flash", agentDescription: "", agentPrompt: "", agentDefaults: { name: "deepseek-flash", description: "Sub-agent running on DeepSeek Flash via deepseek, a custom model outside Anthropic's.", prompt: "You are a sub-agent running on DeepSeek Flash." } }] },
      { id: "gw", baseUrl: "https://gw.example/anthropic", locked: true, keyOk: false, keySource: "none", effort: ["low", "medium", "high", "xhigh", "max"], context: "200k",
        models: [{ id: "gw-model", alias: "claude-gw-model", listedAs: ["claude-gw-model"], name: "gw-model", description: "", vision: false, thinking: false, webSearch: false, context: "200k", effortDefault: "", badge: "", agent: false, agentName: "", agentDescription: "", agentPrompt: "" }] }
    ] };
  window.__cmWrites = [];
  modelsItem.click();
  await sleep(120);
  const panel = document.querySelector(".cdbx-panel");
  ok(!!panel, "the Models panel is mounted");
  if (!panel) return;
  ok(panel.querySelector(".cdbx-h1").textContent === "Custom models", "the heading spells the full name out");
  const state = panel.querySelector(".cdbx-state");
  ok(!!state && /^On - 2 models from 2 providers/.test(state.textContent), "the state line counts models and providers: " + (state && state.textContent));
  {
    // The switch is the Community Features row, drawn first: same markup, same switch.
    const sw = panel.querySelector(".cdbx-models-status .cdbx-switch[role=switch]");
    ok(!!sw && sw.getAttribute("aria-checked") === "true" && !sw.disabled &&
       sw.closest(".cdbx-row").querySelector(".cdbx-id").textContent === "Custom models" &&
       sw.closest(".cdbx-row").querySelector(".cdbx-state") === state,
       "the page opens on the Custom models row with its switch, on");
    ok(!panel.querySelector(".cdbx-models-off"), "on: no off warning");
    // Providers come first, the app-wide choices after them.
    const order = Array.from(panel.querySelectorAll(".cdbx-sec-t")).map((t) => t.textContent);
    ok(order.join(",") === "Providers,Web search,Small / fast model,Sub-agents",
       "the providers come before the app-wide choices: " + order.join(","));
  }
  const reloadBtn = panel.querySelector(".cdbx-models-reload");
  ok(!!reloadBtn && reloadBtn.textContent === "Reload the Code tab" && /picker/.test(reloadBtn.title),
     "a Reload the Code tab button sits next to the switch (the picker is drawn from the page's bootstrap)");
  {
    // The dialog is closed first (Escape on the document, as a hand would), or
    // the reloaded page reopens it on its first section.
    let escapes = 0, reloads = 0;
    const onKey = (ev) => { if (ev.key === "Escape") escapes++; };
    const onReload = (ev) => { reloads++; ev.preventDefault(); }; // a real reload would restart this very page
    document.addEventListener("keydown", onKey);
    document.addEventListener("cdbx:reload", onReload);
    reloadBtn.click();
    document.removeEventListener("keydown", onKey);
    document.removeEventListener("cdbx:reload", onReload);
    ok(escapes === 1 && reloads === 1, "Reload the Code tab sends Escape to the settings dialog, then reloads (cancelable cdbx:reload event)");
    await sleep(200);
  }
  ok(/reach open sessions at once/.test(panel.querySelector(".cdbx-models-files").textContent) &&
     !/routes\.json/.test(panel.querySelector(".cdbx-models-files").textContent),
     "the footer says routing is live (no routes file any more)");
  {
    // Routing on: one plain sentence about the local forwarder, under the switch.
    const note = panel.querySelectorAll(".cdbx-models-status .cdbx-models-routing");
    ok(note.length === 1 && !note[0].classList.contains("cdbx-models-warn") &&
       /requests pass through a local forwarder inside this app/.test(note[0].textContent) &&
       /every other request goes on to Anthropic unchanged/.test(note[0].textContent),
       "routing on: the Models panel says the Code tab's requests pass through a local forwarder: " + (note[0] && note[0].textContent));
    ok(note.length === 1 && !/Remote Control/.test(note[0].textContent), "routing on: the forwarder note does not repeat the Remote Control sentence");
    const LIMITS = [
      "Custom models run in local Code sessions on this computer only - not in Chat, SSH, WSL or Cowork sessions. To run Chat and Cowork on your own models, use third-party inference (Extra -> Deployment); it replaces the claude.ai login for this profile.",
      "A Code session has either custom models or Remote Control. Turning Remote Control on in a session on a Claude model restarts it without custom models; its background shell commands stop. A session on a custom model cannot turn it on.",
      "Programs started inside a Code session (shell commands, hooks, MCP servers) can reach the local forwarder and use these providers.",
      "Custom models that are not listed as 1M share one context size per session: the smallest one declared."];
    window.__cmLimits = LIMITS;
    const lim = panel.querySelectorAll(".cdbx-models-limits li");
    ok(lim.length === 4 && Array.from(lim).every((li, i) => li.textContent === LIMITS[i]) &&
       (panel.textContent.match(/restarts it without custom models/g) || []).length === 1,
       "switch on: the limits note lists the four restrictions, the either-or said once: " + Array.from(lim).map((x) => x.textContent).join(" | "));
    const depLink = panel.querySelector(".cdbx-models-limits li .cdbx-link");
    ok(!!depLink && depLink.textContent === "Deployment" && panel.querySelectorAll(".cdbx-models-limits li .cdbx-link").length === 1,
       "the limits note links the word Deployment (and only that) to the Deployment panel");
    const ua = fieldControl(panel, "User-Agent");
    void ua;
  }
  {
    // The User-Agent help names what the forwarder sends by default.
    panel.querySelector(".cdbx-models-add-provider").click();
    await sleep(30);
    const uf = panel.querySelector(".cdbx-models-form-provider-new");
    const uaRow = Array.from(uf.querySelectorAll(".cdbx-models-field")).find((r) => r.querySelector(".cdbx-id").textContent === "User-Agent");
    const uaHelp = uaRow && uaRow.querySelector(".cdbx-note");
    ok(!!uaHelp && /Empty: "node" \(what the local forwarder and the app send by default\)/.test(uaHelp.textContent) && !/Bun/.test(uaHelp.textContent),
       "the User-Agent help names \"node\" as the empty default, not Bun: " + (uaHelp && uaHelp.textContent));
    Array.from(uf.querySelectorAll("button")).find((b) => b.textContent === "cancel").click();
  }
  {
    // Like every panel, it ends in the files behind it, as links.
    const links = Array.from(panel.querySelectorAll(".cdbx-pathrow .cdbx-pathlink")).map((b) => b.textContent);
    ok(links.indexOf("/home/u/.config/Claude/claude-desktop-extra.json") >= 0 && links.indexOf("/home/u/.config/Claude/claude-desktop-extra.jsonc") >= 0 &&
       links.indexOf("/home/u/.config/Claude/custom-models/secrets.json") < 0,
       "the panel ends in clickable rows for the .json and the .jsonc (not the secrets file): " + JSON.stringify(links));
    // The web-search warning sits in the web-search row.
    const wsRowEl = panel.querySelector("select.cdbx-models-websearch").closest(".cdbx-row");
    const warn = wsRowEl.querySelector(".cdbx-models-warn");
    ok(!!warn && /marked without the web search tool/.test(warn.textContent) &&
       !wsRowEl.querySelector("select.cdbx-models-smallfast"),
       "a searchConflict from the main side shows as a warning in the web-search row");
  }
  const cards = panel.querySelectorAll(".cdbx-models-card");
  ok(cards.length === 2, "one card per provider (" + cards.length + ")");
  if (cards.length !== 2) return;
  ok(cards[0].querySelector(".cdbx-id").textContent === "deepseek", "the editable provider is titled by its id");
  ok(/API key: stored/.test(cards[0].querySelector(".cdbx-state").textContent), "its key line says stored");
  const ws = panel.querySelector("select.cdbx-models-websearch");
  ok(!!ws && ws.value === "claude-deepseek-flash" && ws.options.length === 4 && ws.options[0].value === "" &&
     ws.options[1].textContent === "deepseek / DeepSeek Flash" && ws.options[2].value === "claude-opus-5" && ws.options[3].textContent === "Anthropic / Haiku 4.5",
     "the web-search select: the default, the custom models, then the Anthropic ones; current one selected (" + ws.options.length + ")");
  ok(!Array.from(ws.options).some((o) => o.value === "claude-gw-model"), "a model marked without the web search tool is not offered");
  ws.value = "";
  ws.dispatchEvent(new Event("change", { bubbles: true }));
  await sleep(40);
  ok(window.__cmWrites.indexOf("websearch-set:") >= 0, "picking Anthropic writes an empty value");
  window.__cmWrites = [];
  // The Small / fast model section: the ANTHROPIC_SMALL_FAST_MODEL slot. Unlike
  // the web-search select above it, every configured model qualifies - a model
  // marked without the web search tool is offered here.
  const sf = panel.querySelector("select.cdbx-models-smallfast");
  ok(!!sf && sf.value === "" && sf.options[0].value === "" && /Anthropic's default/.test(sf.options[0].textContent),
     "the small/fast select defaults to Anthropic, first option the default (" + (sf && sf.options.length) + ")");
  ok(Array.from(sf.options).some((o) => o.value === "claude-gw-model"),
     "a model without the web search tool IS offered for the small/fast slot (it is not web search)");
  sf.value = "claude-deepseek-flash";
  sf.dispatchEvent(new Event("change", { bubbles: true }));
  await sleep(40);
  ok(window.__cmWrites.indexOf("smallfast-set:claude-deepseek-flash") >= 0, "picking a model writes the small/fast alias: " + JSON.stringify(window.__cmWrites));
  window.__cmWrites = [];
  // The Sub-agents section: the default sub-agent model and the announce line.
  const sa = panel.querySelector("select.cdbx-models-subagent");
  ok(!!sa && sa.value === "" && sa.options.length === 3 && /Claude Code's default/.test(sa.options[0].textContent) &&
     sa.options[1].value === "claude-deepseek-flash" && sa.options[2].textContent === "gw / gw-model",
     "the default sub-agent model select: the CLI's default, then every custom model (" + (sa && sa.options.length) + ")");
  ok(!!sa && /general-purpose and Plan/.test(sa.closest(".cdbx-row").querySelector(".cdbx-note").textContent) &&
     /Explore is pinned/.test(sa.closest(".cdbx-row").querySelector(".cdbx-note").textContent),
     "its note names the built-in types it affects, and the one it does not");
  sa.value = "claude-deepseek-flash";
  sa.dispatchEvent(new Event("change", { bubbles: true }));
  await sleep(40);
  ok(window.__cmWrites.indexOf("subagent-set:claude-deepseek-flash") >= 0, "picking a model writes its alias: " + JSON.stringify(window.__cmWrites));
  window.__cmWrites = [];
  const an = panel.querySelector("button.cdbx-models-announce-box.cdbx-switch[role=switch]");
  ok(!!an && an.getAttribute("aria-checked") === "true" && !an.disabled, "Tell Claude about custom models is a switch, on");
  const anText = panel.querySelector(".cdbx-models-announce");
  ok(!!anText && /^Custom models available in this app/.test(anText.textContent) && /sub-agent type deepseek-flash/.test(anText.textContent),
     "and the line new sessions get is shown under it");
  an.click();
  await sleep(40);
  ok(window.__cmWrites.indexOf("announce-set:false") >= 0, "switching it off writes false: " + JSON.stringify(window.__cmWrites));
  window.__cmWrites = [];
  {
    const rc = panel.querySelector("button.cdbx-models-prefer-rc-box.cdbx-switch[role=switch]");
    ok(!!rc && rc.getAttribute("aria-checked") === "false" && !rc.disabled && !rc.title &&
       rc.getAttribute("aria-label") === "prefer Remote Control in new sessions", "Prefer Remote Control is a switch, off by default");
    ok(panel.querySelector("button.cdbx-models-announce-box").closest(".cdbx-row").nextElementSibling === rc.closest(".cdbx-row"), "it sits right after the announce row");
    ok(/Prefer Remote Control in new sessions/.test(rc.closest(".cdbx-row").textContent) &&
       rc.closest(".cdbx-row").querySelector(".cdbx-note").textContent === "A Code session has either custom models or Remote Control. With this on and the app's own \"Remote Control on by default\" setting, new sessions on a Claude model start without custom models, so that Remote Control can connect. Sessions you start on a custom model keep custom models." &&
       /Sessions you start on a custom model keep custom models\./.test(rc.closest(".cdbx-row").textContent), "its title and note are shown");
    rc.click();
    ok(rc.disabled, "the switch is disabled while the call runs");
    await sleep(40);
    ok(window.__cmWrites.indexOf("prefer-rc-set:true") >= 0, "switching it on writes true: " + JSON.stringify(window.__cmWrites));
    ok(((document.querySelector(".cdbx-toast") || {}).textContent || "") === "New sessions on a Claude model start without custom models, for Remote Control",
       "the toast says what the switch guarantees: " + ((document.querySelector(".cdbx-toast") || {}).textContent || ""));
    window.__cmWrites = [];
  }
  ok(/handed to each session as it opens/.test(panel.querySelector(".cdbx-models-files").textContent),
     "the footer says the sub-agent settings apply to sessions opened afterwards");
  ok(cards[1].classList.contains("cdbx-models-locked") && /set in claude-desktop-extra\.jsonc/.test(cards[1].querySelector(".cdbx-id").textContent),
     "the .jsonc provider is drawn locked and says so");
  ok(/MISSING/.test(cards[1].querySelector(".cdbx-state").textContent), "a provider without a key says so");
  ok(!cards[1].querySelector(".cdbx-models-add") && !Array.from(cards[1].querySelectorAll("button")).some((b) => b.textContent === "remove"),
     "a locked provider offers neither Add a model nor remove");
  const row = cards[0].querySelector(".cdbx-models-list .cdbx-row");
  ok(!!row && /in the picker as claude-deepseek-flash\[1m\] - 1M context/.test(row.querySelector(".cdbx-note").textContent) &&
     /default effort max/.test(row.querySelector(".cdbx-note").textContent), "the model row states the id it is listed under, its context and default effort: " + row.querySelector(".cdbx-note").textContent);
  ok(/sub-agent type deepseek-flash/.test(row.querySelector(".cdbx-note").textContent), "and its sub-agent type");
  ok(/no sub-agent type/.test(cards[1].querySelector(".cdbx-models-list .cdbx-row .cdbx-note").textContent), "a model without one says so");
  ok(/in the picker as claude-gw-model - 200k context/.test(cards[1].querySelector(".cdbx-models-list .cdbx-row .cdbx-note").textContent),
     "a 200k model says so");
  ok(/effort levels low\/high\/max/.test(cards[0].querySelector(".cdbx-state").textContent), "the provider card states its effort levels");

  // Add a model: the form's fields reach the bridge as typed.
  cards[0].querySelector(".cdbx-models-add").click();
  await sleep(30);
  const form = cards[0].querySelector(".cdbx-models-form-model-new");
  ok(!!form, "Add a model opens a form inside the card");
  if (form) {
    const inputs = form.querySelectorAll("input.cdbx-input");
    inputs[0].value = "deepseek-pro";
    inputs[1].value = "DeepSeek Pro";
    ok(!form.querySelector(".cdbx-models-level"), "a model form has no effort-level boxes - they belong to the provider");
    const selects = form.querySelectorAll("select");
    const effortSel = selects[0], contextSel = selects[1];
    ok(Array.from(effortSel.options).map((o) => o.value).join(",") === "low,high,max" && effortSel.value === "max",
       "the default select lists the provider's levels, the highest preselected: " + effortSel.value);
    effortSel.value = "high";
    ok(!!contextSel && Array.from(contextSel.options).map((o) => o.value).join(",") === "1m,200k,128k,both" && contextSel.value === "1m",
       "the context select offers 1M / 200k / 128k / both (no 64k), the provider's (preset) value preselected: " + (contextSel && contextSel.value));
    const ctxNote = contextSel.closest(".cdbx-models-field").querySelector(".cdbx-note");
    ok(!!ctxNote && /context gauge/.test(ctxNote.textContent) && /real window or less/.test(ctxNote.textContent) && /Preset default: 1m/.test(ctxNote.textContent),
       "the context help explains what the window drives, to pick the real window or less, and the preset default");
    const shared = form.querySelector(".cdbx-models-shared-context");
    ok(!!shared && shared.style.display === "none", "1M picked: the shared-size sentence is hidden");
    contextSel.value = "128k"; contextSel.dispatchEvent(new Event("change"));
    ok(!!shared && shared.style.display === "" &&
       shared.textContent.indexOf("In a session, the smallest size among the custom models that are not listed as 1M is used for all of them.") === 0,
       "a bare size picked: one sentence says the smallest size is shared: " + (shared && shared.textContent));
    contextSel.value = "1m"; contextSel.dispatchEvent(new Event("change"));
    contextSel.value = "both";
    const boxes = form.querySelectorAll(".cdbx-models-field > .cdbx-row-aside > input[type=checkbox]");
    boxes[1].checked = false; // images off
    boxes[2].checked = false; // web search tool off
    ok(boxes.length === 4 && boxes[3].checked, "the form offers the sub-agent type, ticked by default (" + boxes.length + " boxes)");
    const agentPrompt = form.querySelector("textarea.cdbx-models-agent-prompt");
    ok(!!agentPrompt && agentPrompt.placeholder === "generated" && inputs.length === 6 && /generated from the display name/.test(inputs[4].placeholder),
       "with a name, a description and a prompt, the generated ones as placeholders");
    inputs[4].value = "Pro-Fanout";
    inputs[5].value = "Fan-out only, never a judge";
    agentPrompt.value = "Do the step.";
    Array.from(form.querySelectorAll("button")).find((b) => b.textContent === "Add model").click();
    await sleep(60);
    ok(window.__cmWrites.indexOf("model-set:deepseek:deepseek-pro:DeepSeek Pro:true:false:high:false:both") >= 0,
       "Add model sends provider id, model id, name, thinking, images, effort default, web search and context: " + JSON.stringify(window.__cmWrites));
    ok(window.__cmWrites.indexOf("model-agent:deepseek:deepseek-pro:true:Pro-Fanout:Fan-out only, never a judge:Do the step.") >= 0,
       "and the sub-agent fields as typed: " + JSON.stringify(window.__cmWrites));
  }

  // Add a provider: a button opens the form; the preset prefills, the key
  // travels only when typed.
  ok(!panel.querySelector(".cdbx-models-form-provider-new"), "the provider form is not open until asked");
  panel.querySelector(".cdbx-models-add-provider").click();
  await sleep(30);
  const addForm = panel.querySelector(".cdbx-models-form-provider-new");
  ok(!!addForm, "Add a provider opens the form under the button");
  if (addForm) {
    const preset = addForm.querySelector("select");
    preset.value = "opencode-go";
    preset.dispatchEvent(new Event("change", { bubbles: true }));
    const f = addForm.querySelectorAll("input.cdbx-input");
    ok(f.length === 6 && f[0].value === "opencode-go" && f[1].value === "https://opencode.ai/inference/go/anthropic" &&
       f[3].value === "https://opencode.ai/inference/go/v1/models" &&
       fieldControl(addForm, "User-Agent") === f[4] && f[4].value === "claude-desktop-extra/1.0" &&
       fieldControl(addForm, "Session header") === f[5] && f[5].value === "x-opencode-session" &&
       fieldControl(addForm, "Drop the billing line").checked === true,
       "opencode-go preset prefills id, URLs, User-Agent, Session header and billing-line switch");
    preset.value = "deepseek";
    preset.dispatchEvent(new Event("change", { bubbles: true }));
    ok(f[0].value === "deepseek" && f[1].value === "https://api.deepseek.com/anthropic" && f[3].value === "https://api.deepseek.com/v1/models" && f.length === 6,
       "the preset prefills id, base URL and models URL (and resets User-Agent / Session header / billing line)");
    ok(fieldControl(addForm, "User-Agent") === f[4] && f[4].value === "" &&
       fieldControl(addForm, "Session header") === f[5] && f[5].value === "" &&
       fieldControl(addForm, "Drop the billing line").checked === false,
       "a new deepseek provider's User-Agent and Session header start empty and the billing line is kept");
    f[4].value = "MyAgent/1.0";
    f[5].value = "x-opencode-session";
    fieldControl(addForm, "Drop the billing line").checked = true;
    const plv = addForm.querySelectorAll(".cdbx-models-level input[type=checkbox]");
    ok(plv.length === 5 && Array.from(plv).map((c) => c.checked).join(",") === "true,false,true,false,true",
       "and ticks the effort levels it knows (low/high/max)");
    const pdetect = Array.from(addForm.querySelectorAll("button")).find((b) => b.textContent === "detect");
    ok(!!pdetect && pdetect.disabled, "detect waits for the provider to exist with a key and a model");
    ok(f[2].type === "password" && f[2].value === "", "the key field is a password field and starts empty");
    f[0].value = "ds2";
    f[2].value = "sk-secret-123456";
    Array.from(addForm.querySelectorAll("button")).find((b) => b.textContent === "Add provider").click();
    await sleep(80);
    ok(window.__cmWrites.some((w) => w === "provider-set:ds2:https://api.deepseek.com/anthropic:key:deepseek:https://api.deepseek.com/v1/models:low/high/max"),
       "Add provider sends the id, URL, key, preset, models URL and effort levels: " + JSON.stringify(window.__cmWrites));
    const sentP = (window.__cmProviderPayloads || []).filter((p) => p.id === "ds2").pop();
    ok(!!sentP && sentP.userAgent === "MyAgent/1.0" && sentP.sessionHeader === "x-opencode-session" && sentP.stripBillingHeader === true,
       "and the User-Agent, Session header and billing-line switch: " + JSON.stringify(sentP));
    ok(!window.__cmWrites.some((w) => /^model-set:ds2/.test(w)), "no model is added silently - fetch models is the next step");
    ok(!/sk-secret-123456/.test(panel.textContent), "the key never appears in the panel");
    // By hand (no preset): the provider alone, the card's Add a model is next.
    window.__cmWrites = [];
    panel.querySelector(".cdbx-models-add-provider").click();
    await sleep(30);
    const addForm2 = panel.querySelector(".cdbx-models-form-provider-new");
    const g = addForm2.querySelectorAll("input.cdbx-input");
    g[0].value = "gw2"; g[1].value = "https://gw.example/anthropic";
    Array.from(addForm2.querySelectorAll("button")).find((b) => b.textContent === "Add provider").click();
    await sleep(80);
    ok(window.__cmWrites.length === 1 && window.__cmWrites[0] === "provider-set:gw2:https://gw.example/anthropic:nokey:::low/medium/high/xhigh/max",
       "by hand: only the provider is created, no preset, all five levels: " + JSON.stringify(window.__cmWrites));
    const sentG = (window.__cmProviderPayloads || []).filter((p) => p.id === "gw2").pop();
    ok(!!sentG && sentG.userAgent === "" && sentG.sessionHeader === "" && sentG.stripBillingHeader === false,
       "untouched, they go empty and off: " + JSON.stringify(sentG));
    ok(!!sentG && sentG.noKey === false, "by hand, the needs-no-key box is off: " + JSON.stringify(sentG && sentG.noKey));
    // Keyless: the box, ticked by a preset that says so; the warning when the
    // endpoint is not on this computer.
    window.__cmConfig.presets.push({ id: "ollama", label: "Ollama (local)", baseUrl: "http://localhost:11434",
      modelsUrl: "http://localhost:11434/v1/models", noKey: true, context: "128k", keyHint: "no key needed" });
    panel.querySelector(".cdbx-models-add-provider").click();
    await sleep(30);
    const kf = panel.querySelector(".cdbx-models-form-provider-new");
    const ksel = kf.querySelector("select");
    const nk = fieldControl(kf, "This endpoint needs no API key");
    ok(!!nk && nk.type === "checkbox" && nk.checked === false, "the provider form has a \"This endpoint needs no API key\" box, off by default");
    ksel.value = "ollama";
    ksel.dispatchEvent(new Event("change", { bubbles: true }));
    const kurl = fieldControl(kf, "Base URL"), kkey = fieldControl(kf, "API key");
    const kwarn = kf.querySelector(".cdbx-models-nokey-remote");
    ok(nk.checked === true && kurl.value === "http://localhost:11434" && /none needed/.test(kkey.placeholder) && !!kwarn && kwarn.style.display === "none",
       "the Ollama preset ticks it, the key field says none is needed, no warning on localhost: " + kkey.placeholder);
    kurl.value = "http://192.168.1.20:11434"; kurl.dispatchEvent(new Event("input", { bubbles: true }));
    ok(kwarn.style.display === "" && kwarn.textContent === "This endpoint is not on this computer: requests to it go out without a key.",
       "keyless on a LAN address: the form warns: " + kwarn.textContent);
    nk.checked = false; nk.dispatchEvent(new Event("change", { bubbles: true }));
    ok(kwarn.style.display === "none", "and stops warning when the box is off");
    nk.checked = true; nk.dispatchEvent(new Event("change", { bubbles: true }));
    kurl.value = "http://127.0.0.1:11434"; kurl.dispatchEvent(new Event("input", { bubbles: true }));
    ok(kwarn.style.display === "none", "127.0.0.1 is this computer: no warning");
    kurl.value = "http://localhost:11434"; kurl.dispatchEvent(new Event("input", { bubbles: true }));
    Array.from(kf.querySelectorAll("button")).find((b) => b.textContent === "Add provider").click();
    await sleep(80);
    const sentK = (window.__cmProviderPayloads || []).filter((p) => p.id === "ollama").pop();
    ok(!!sentK && sentK.noKey === true && sentK.apiKey === "" && sentK.preset === "ollama", "Add provider sends noKey: true: " + JSON.stringify(sentK));
    window.__cmConfig.presets.pop();

  // Edit the existing provider: detect is live there and ticks what the
  // provider accepted.
  window.__cmWrites = [];
  // The panel redraws after every write, so re-query the card.
  const card0 = panel.querySelectorAll(".cdbx-models-card")[0];
  Array.from(card0.querySelectorAll(".cdbx-row-aside button")).find((b) => b.textContent === "edit").click();
  await sleep(30);
  const editForm = card0.querySelector(".cdbx-models-form");
  ok(!!editForm, "edit opens the provider form in the card");
  if (editForm) {
    const edetect = Array.from(editForm.querySelectorAll("button")).find((b) => b.textContent === "detect");
    ok(!!edetect && !edetect.disabled, "detect is live on a saved provider with a key and a model");
    edetect.click();
    await sleep(60);
    ok(window.__cmWrites.indexOf("probe:deepseek:") >= 0, "detect probes the provider (its first model)");
    const elv = editForm.querySelectorAll(".cdbx-models-level input[type=checkbox]");
    ok(Array.from(elv).map((c) => c.checked).join(",") === "true,false,false,false,true", "the boxes follow the provider's answer");
    Array.from(editForm.querySelectorAll("button")).find((b) => b.textContent === "cancel").click();
  }
  {
    // A save that moved the base URL to another host: the main side cleared
    // the key, and the toast asks for it again.
    const cfg = window.__cmConfig;
    window.__cmConfig = Object.assign({}, cfg, { keyCleared: true });
    const cardE = panel.querySelectorAll(".cdbx-models-card")[0];
    Array.from(cardE.querySelectorAll(".cdbx-row-aside button")).find((b) => b.textContent === "edit").click();
    await sleep(30);
    const f2 = cardE.querySelector(".cdbx-models-form");
    const save = f2 && Array.from(f2.querySelectorAll("button")).find((b) => b.textContent === "Save");
    if (save) { save.click(); await sleep(60); }
    const toastEl = document.querySelector(".cdbx-toast");
    ok(!!toastEl && /stored key was cleared: paste the key again/.test(toastEl.textContent) && /cdbx-toast-bad/.test(toastEl.className),
       "a key cleared by a host change is announced: " + (toastEl && toastEl.textContent));
    // The same save with what else was cleared.
    for (const [flags, said] of [[{ headersCleared: true, extraBodyCleared: true }, "the custom headers and the extra body fields were cleared (add them again in the config file)"],
      [{ extraBodyCleared: true }, "so the extra body fields were cleared (add them again in the config file)"],
      [{ keyCleared: true, headersCleared: true }, "the stored key and the custom headers were cleared: paste the key again"]]) {
      window.__cmConfig = Object.assign({}, cfg, flags);
      const c = panel.querySelectorAll(".cdbx-models-card")[0];
      Array.from(c.querySelectorAll(".cdbx-row-aside button")).find((b) => b.textContent === "edit").click();
      await sleep(30);
      Array.from(c.querySelectorAll(".cdbx-models-form button")).find((b) => b.textContent === "Save").click();
      await sleep(60);
      const t = document.querySelector(".cdbx-toast");
      ok(!!t && t.textContent.indexOf(said) !== -1, "a host change names what it cleared: " + (t && t.textContent));
    }
    window.__cmConfig = cfg;
    await sleep(20);
  }
  {
    // Models that would still carry one of Anthropic's ids under their
    // provider's prefix were skipped by the main side: the card names them
    // and offers to remove them. A native (api.anthropic.com) card says so.
    const cfg = window.__cmConfig;
    const saveVia = async (card) => {
      Array.from(card.querySelectorAll(".cdbx-row-aside button")).find((b) => b.textContent === "edit").click();
      await sleep(30);
      const f = card.querySelector(".cdbx-models-form");
      const s = f && Array.from(f.querySelectorAll("button")).find((b) => b.textContent === "Save");
      if (s) { s.click(); await sleep(60); }
    };
    window.__cmConfig = JSON.parse(JSON.stringify(cfg));
    // The stored User-Agent and switch fill the edit form; a native provider has no switch.
    const editedForm = async () => {
      const card = panel.querySelectorAll(".cdbx-models-card")[0];
      Array.from(card.querySelectorAll(".cdbx-row-aside button")).find((b) => b.textContent === "edit").click();
      await sleep(30);
      return card.querySelector(".cdbx-models-form");
    };
    window.__cmConfig.providers[0].userAgent = "Other/2.0";
    window.__cmConfig.providers[0].sessionHeader = "x-opencode-session";
    window.__cmConfig.providers[0].stripBillingHeader = true;
    await saveVia(panel.querySelectorAll(".cdbx-models-card")[0]);
    const cardState0 = panel.querySelectorAll(".cdbx-models-card")[0].querySelector(".cdbx-state").textContent;
    const cardState1 = panel.querySelectorAll(".cdbx-models-card")[1].querySelector(".cdbx-state").textContent;
    ok(cardState0.indexOf(" - session header x-opencode-session") !== -1 && cardState1.indexOf("session header") === -1,
       "provider card shows session header when set and omits it when empty: " + cardState0);
    let ef = await editedForm();
    ok(fieldControl(ef, "User-Agent").value === "Other/2.0" &&
       fieldControl(ef, "Session header").value === "x-opencode-session" &&
       fieldControl(ef, "Drop the billing line").checked === true,
       "a compatible provider's form shows its User-Agent, Session header and its billing-line switch");
    Array.from(ef.querySelectorAll("button")).find((b) => b.textContent === "cancel").click();

    // Edit an existing opencode-go provider, clear its preset defaults and Save:
    window.__cmConfig = JSON.parse(JSON.stringify(cfg));
    window.__cmConfig.providers[0] = Object.assign({}, cfg.providers[0], {
      id: "ocgo", preset: "opencode-go", baseUrl: "https://opencode.ai/inference/go/anthropic",
      userAgent: "claude-desktop-extra/1.0", sessionHeader: "x-opencode-session", stripBillingHeader: true
    });
    await saveVia(panel.querySelectorAll(".cdbx-models-card")[0]);
    const editOc = await editedForm();
    ok(!editOc.querySelector("select") && fieldControl(editOc, "Provider id").disabled === true &&
       fieldControl(editOc, "User-Agent").value === "claude-desktop-extra/1.0" &&
       fieldControl(editOc, "Session header").value === "x-opencode-session" &&
       fieldControl(editOc, "Drop the billing line").checked === true,
       "editing an existing opencode-go provider locks id, hides Preset, and pre-fills its defaults");
    fieldControl(editOc, "User-Agent").value = "";
    fieldControl(editOc, "Session header").value = "";
    fieldControl(editOc, "Drop the billing line").checked = false;
    Array.from(editOc.querySelectorAll("button")).find((b) => b.textContent === "Save").click();
    await sleep(60);
    const savedOc = (window.__cmProviderPayloads || []).filter((p) => p.id === "ocgo").pop();
    ok(!!savedOc && savedOc.preset === "opencode-go" && savedOc.userAgent === "" &&
       savedOc.sessionHeader === "" && savedOc.stripBillingHeader === false,
       "clearing fields on an edited opencode-go provider submits empty/false overrides: " + JSON.stringify(savedOc));

    // DOM XSS safety on p.sessionHeader and Add-a-provider keyCleared toast without TypeError:
    window.__cmConfig = JSON.parse(JSON.stringify(cfg));
    window.__cmConfig.providers[0].sessionHeader = '<img src=x onerror="window.__xss=5">';
    await saveVia(panel.querySelectorAll(".cdbx-models-card")[0]);
    const xssCard = panel.querySelectorAll(".cdbx-models-card")[0];
    ok(xssCard.querySelector(".cdbx-state").textContent.indexOf('<img src=x onerror="window.__xss=5">') !== -1 &&
       xssCard.querySelectorAll("img").length === 0 && window.__xss === undefined,
       "p.sessionHeader renders as literal text with zero HTML execution");

    window.__cmConfig = Object.assign({}, cfg, { keyCleared: true });
    panel.querySelector(".cdbx-models-add-provider").click();
    await sleep(30);
    const addCleared = panel.querySelector(".cdbx-models-form-provider-new");
    const acIn = addCleared.querySelectorAll("input.cdbx-input");
    acIn[0].value = "deepseek"; acIn[1].value = "https://other.example/anthropic";
    Array.from(addCleared.querySelectorAll("button")).find((b) => b.textContent === "Add provider").click();
    await sleep(60);
    const tCleared = document.querySelector(".cdbx-toast");
    ok(!!tCleared && /Provider deepseek saved - its base URL moved to another host/.test(tCleared.textContent),
       "adding a provider that matches an existing id on a new origin handles keyCleared without null crash");
    window.__cmConfig = JSON.parse(JSON.stringify(cfg));
    window.__cmConfig.providers[0].shadowed = ["claude-opus-5-5", "claude-sonnet-5-5"];
    window.__cmConfig.providers[0].native = true;
    window.__cmConfig.providers[0].userAgent = "Pre/1.0";
    await saveVia(panel.querySelectorAll(".cdbx-models-card")[0]);
    ef = await editedForm();
    ok(fieldControl(ef, "User-Agent").value === "Pre/1.0" && fieldControl(ef, "Drop the billing line") === null,
       "a native provider's form shows its User-Agent and no billing-line switch (Anthropic uses that line)");
    Array.from(ef.querySelectorAll("button")).find((b) => b.textContent === "cancel").click();
    const cardS = panel.querySelectorAll(".cdbx-models-card");
    const line = cardS[0].querySelector(".cdbx-models-shadowed");
    ok(!!line && /^Skipped: claude-opus-5-5, claude-sonnet-5-5 - listed under this provider's id, they would still carry one of Anthropic's own model ids/.test(line.textContent) &&
       /Give the provider another id, or remove them\./.test(line.textContent) && /cdbx-models-warn/.test(line.className),
       "models that would still carry an Anthropic id are named as skipped, as a warning: " + (line && line.textContent));
    ok(!cardS[1].querySelector(".cdbx-models-shadowed"), "no such line on a provider without any");
    ok(/Anthropic's API on your API credit: the CLI's requests go as they are \(prompt caching kept\), Claude models listed as claude-deepseek-<model>/.test(cardS[0].textContent) &&
       !/Anthropic's API on your API credit/.test(cardS[1].textContent), "a native provider's card says how it is used");
    const rm = line && line.querySelector("button");
    ok(!!rm && rm.textContent === "remove them", "with a button to remove them");
    if (rm) {
      window.__cmWrites = [];
      rm.click();
      await sleep(80);
      ok(window.__cmWrites.join("|") === "model-delete:deepseek:claude-opus-5-5|model-delete:deepseek:claude-sonnet-5-5",
         "which deletes each skipped id, one after the other: " + window.__cmWrites.join("|"));
    }
    window.__cmConfig = cfg;
    await saveVia(panel.querySelectorAll(".cdbx-models-card")[0]);
    ok(!panel.querySelector(".cdbx-models-shadowed"), "gone once the main side reports none");
  }

  // Fetch models: the provider's list as a checklist, added ones disabled,
  // the picked ones added with the preset's effort levels.
  window.__cmWrites = [];
  const cardF = panel.querySelectorAll(".cdbx-models-card")[0];
  const fetchBtn = Array.from(cardF.querySelectorAll("button")).find((b) => b.textContent === "Fetch models");
  ok(!!fetchBtn && !fetchBtn.disabled, "Fetch models is offered on a provider with a key");
  fetchBtn.click();
  await sleep(60);
  const fetched = cardF.querySelector(".cdbx-models-fetched");
  ok(!!fetched && window.__cmWrites.indexOf("list:deepseek") >= 0, "the list is asked from the bridge and shown in the card");
  if (fetched) {
    const cbs = fetched.querySelectorAll("input[type=checkbox]");
    ok(cbs.length === 2 && cbs[0].checked && cbs[0].disabled && !cbs[1].checked, "the already-configured model is ticked and disabled, the other free");
    cbs[1].checked = true;
    Array.from(fetched.querySelectorAll("button")).find((b) => b.textContent === "Add selected").click();
    await sleep(80);
    ok(window.__cmWrites.some((w) => /^model-set:deepseek:deepseek-v4-pro:/.test(w)),
       "Add selected creates the ticked model: " + JSON.stringify(window.__cmWrites));
    ok(!fetched.querySelector(".cdbx-models-filter"), "a short list has no filter box");
  }
  // A long listing (a gateway) gets a filter box; a stated 1M context is
  // shown and travels with the added model.
  window.__cmModelsList = { ok: true, source: "https://openrouter.ai/api/v1/models", models: Array.from({ length: 14 }, (_, i) => (
    i === 0 ? { id: "qwen/qwen3.8-max-0902", name: "Qwen: Qwen3.8 Max", context: "1m" }
    : i === 1 ? { id: "z-ai/glm-5.3", name: "Z.ai: GLM 5.3", context: "1m" }
    : { id: "vendor/model-" + i, name: "Model " + i, context: "200k" })) };
  window.__cmWrites = [];
  fetchBtn.click();
  await sleep(60);
  const fetched2 = cardF.querySelector(".cdbx-models-fetched");
  const filt = fetched2 && fetched2.querySelector(".cdbx-models-filter");
  ok(!!filt, "a listing of more than 12 models gets a filter box");
  if (filt) {
    const labels = Array.from(fetched2.querySelectorAll(".cdbx-models-level"));
    ok(labels.length === 14 && /qwen\/qwen3\.8-max-0902 \(Qwen: Qwen3\.8 Max\) - 1M/.test(labels[0].textContent) && !/1M/.test(labels[2].textContent),
       "each entry shows id, name and 1M when the listing states it: " + labels[0].textContent);
    filt.value = "glm";
    filt.dispatchEvent(new Event("input", { bubbles: true }));
    ok(labels.filter((l) => !l.hidden).length === 1 && /glm-5\.3/.test(labels.find((l) => !l.hidden).textContent), "the filter narrows the checklist by id or name");
    filt.value = "";
    filt.dispatchEvent(new Event("input", { bubbles: true }));
    ok(labels.every((l) => !l.hidden), "an empty filter shows everything again");
    labels[0].querySelector("input").checked = true;
    Array.from(fetched2.querySelectorAll("button")).find((b) => b.textContent === "Add selected").click();
    await sleep(80);
    ok(window.__cmWrites.some((w) => w === "model-set:deepseek:qwen/qwen3.8-max-0902:Qwen: Qwen3.8 Max:undefined:undefined:undefined:undefined:1m"),
       "a listed model is added with its name and the listing's context: " + JSON.stringify(window.__cmWrites));
  }
  window.__cmModelsList = null;
  }

  // Test and remove on the editable provider.
  const btns = Array.from(panel.querySelectorAll(".cdbx-models-card")[0].querySelectorAll(".cdbx-row-aside button"));
  const test = btns.find((b) => b.textContent === "test");
  ok(!!test && !test.disabled, "test is offered on a provider with a key and a model");
  if (test) {
    test.click(); await sleep(40);
    ok(window.__cmWrites.indexOf("test:deepseek") >= 0, "test calls the bridge");
    const line = panel.querySelectorAll(".cdbx-models-card")[0].querySelector(".cdbx-models-testline");
    ok(!!line && !line.hidden && /answered \(deepseek-flash, HTTP 200\)/.test(line.textContent), "the result stays on the card: " + (line && line.textContent));
    // Issue #377: the context Ollama runs the tested model with, when the
    // answer carries it. Exact strings: the wording is the feature.
    const HEAD = "Provider deepseek answered (deepseek-flash, HTTP 200)";
    const variants = [
      [null, HEAD, false, "no ollama field: the line is exactly as before"],
      [{ context: 131072, gpuPercent: 100, window: 128000 }, HEAD + ". Ollama runs it with a context of 131,072 tokens.", false,
        "a context at or above the declared window: a plain line"],
      [{ context: 49152, gpuPercent: 100, window: 128000 }, HEAD + ". Ollama runs it with a context of 49,152 tokens, less than the 128k declared here: " +
        "a long session reaches Ollama's limit before the app compacts the conversation. Raise the context in Ollama or keep sessions short.", true,
        "between 48,000 and the declared window: a warning naming both"],
      [{ context: 200000, gpuPercent: null, window: 1000000 }, HEAD + ". Ollama runs it with a context of 200,000 tokens, less than the 1M declared here: " +
        "a long session reaches Ollama's limit before the app compacts the conversation. Raise the context in Ollama or keep sessions short.", true,
        "a 1M model: the window is named 1M"],
      [{ context: 4096, gpuPercent: 75, window: 128000 }, HEAD + ", but Ollama runs it with a context of 4,096 tokens. A Code session's own request is about 47,000 tokens, " +
        "so Ollama refuses or cuts the prompt at once or after a few turns. Raise the context in Ollama: start it with OLLAMA_CONTEXT_LENGTH=64000 or more, or use a model copy made with " +
        "\"PARAMETER num_ctx\" (Ollama recipe, step 2). 25% of the model runs on the CPU, which slows every turn.", true,
        "at or below 48,000: the Code-session warning, plus the CPU share"],
      [{ context: 48000, gpuPercent: 99, window: 200000 }, HEAD + ", but Ollama runs it with a context of 48,000 tokens. A Code session's own request is about 47,000 tokens, " +
        "so Ollama refuses or cuts the prompt at once or after a few turns. Raise the context in Ollama: start it with OLLAMA_CONTEXT_LENGTH=64000 or more, or use a model copy made with " +
        "\"PARAMETER num_ctx\" (Ollama recipe, step 2). 1% of the model runs on the CPU, which slows every turn.", true,
        "exactly 48,000 is still too small; 99% on the GPU says 1% on the CPU"],
      [{ context: "lots" }, HEAD, false, "an ollama field without a numeric context is ignored"]
    ];
    for (const [o, want, warn, label] of variants) {
      window.__cmTestReply = o ? { ok: true, status: 200, model: "deepseek-flash", ollama: o } : null;
      test.click(); await sleep(40);
      const l = panel.querySelectorAll(".cdbx-models-card")[0].querySelector(".cdbx-models-testline");
      ok(!!l && l.textContent === want && l.classList.contains("cdbx-models-warn") === warn, label + ": " + (l && l.textContent));
    }
    window.__cmTestReply = null;
  }
  // The locked card has no key: test says so on the card instead of staying mute.
  const lockedTest = Array.from(panel.querySelectorAll(".cdbx-models-card")[1].querySelectorAll(".cdbx-row-aside button")).find((b) => b.textContent === "test");
  if (lockedTest) {
    window.__cmWrites = [];
    lockedTest.click(); await sleep(20);
    const line2 = panel.querySelectorAll(".cdbx-models-card")[1].querySelector(".cdbx-models-testline");
    ok(!!line2 && !line2.hidden && /no API key/.test(line2.textContent) && window.__cmWrites.indexOf("test:gw") < 0,
       "test without a key explains instead of calling the bridge: " + (line2 && line2.textContent));
  }
  const rm = btns.find((b) => b.textContent === "remove");
  if (rm) {
    rm.click();
    await sleep(20);
    ok(rm.textContent === "remove? click again" && window.__cmWrites.indexOf("provider-delete:deepseek") < 0, "remove asks for a second click");
    rm.click();
    await sleep(40);
    ok(window.__cmWrites.indexOf("provider-delete:deepseek") >= 0, "the second click deletes");
  }

  // What else a provider's requests carry is said on its card, by name.
  {
    const saved = window.__cmConfig;
    const base = saved.providers[0];
    const withSent = (id, headerNames, extraBody) => Object.assign({}, base, { id, headerNames, extraBody });
    window.__cmConfig = Object.assign({}, saved, { providers: [withSent("sent-both", ["X-Title"], ["provider"]),
      withSent("sent-many", ["X-Title", "X-Org"], ["provider", "<b>models</b>"]), withSent("sent-head", ["X-Title"], []),
      withSent("sent-body", [], ["provider"]), withSent("sent-none", [], []), withSent("sent-old", undefined, undefined)] });
    modelsItem.click();
    await sleep(120);
    const notes = {};
    document.querySelectorAll(".cdbx-panel .cdbx-models-card").forEach((c) => {
      notes[c.querySelector(".cdbx-id").textContent] = Array.from(c.querySelectorAll(".cdbx-models-sent"));
    });
    const textOf = (id) => (notes[id] || []).map((n) => n.textContent).join("|");
    ok(textOf("sent-both") === "Also sent to this provider: header X-Title with every request; body field provider with every model request.", "a card names the extra header and body field: " + textOf("sent-both"));
    ok(textOf("sent-many") === "Also sent to this provider: headers X-Title, X-Org with every request; body fields provider, <b>models</b> with every model request." &&
       notes["sent-many"][0].children.length === 0, "several are listed in the plural, as text: " + textOf("sent-many"));
    ok(textOf("sent-head") === "Also sent to this provider: header X-Title with every request." &&
       textOf("sent-body") === "Also sent to this provider: body field provider with every model request.", "an empty half is left out");
    ok(!!notes["sent-none"] && notes["sent-none"].length === 0 && !!notes["sent-old"] && notes["sent-old"].length === 0, "no line when nothing is added");
    // A new model's Images box follows the id where the preset says which ids take images, until it is ticked by hand.
    window.__cmConfig = Object.assign({}, saved, { providers: [Object.assign({}, base, { id: "see", visionOnly: "^anthropic/" }), Object.assign({}, base, { id: "all", visionOnly: "" })] });
    modelsItem.click();
    await sleep(120);
    const newForm = async (i) => {
      const c = document.querySelectorAll(".cdbx-panel .cdbx-models-card")[i];
      c.querySelector(".cdbx-models-add").click();
      await sleep(30);
      const f = c.querySelector(".cdbx-models-form-model-new");
      return { box: fieldControl(f, "Images"), type: (v) => { const el = fieldControl(f, "Model id"); el.value = v; el.dispatchEvent(new Event("input", { bubbles: true })); } };
    };
    const nf = await newForm(0), seenBoxes = [nf.box.checked];
    for (const id of ["z-ai/glm", "anthropic/claude-haiku-5.5", "openai/gpt"]) { nf.type(id); seenBoxes.push(nf.box.checked); }
    nf.box.click(); nf.type("z-ai/glm"); seenBoxes.push(nf.box.checked);
    ok(seenBoxes.join() === "true,false,true,false,true", "the Images box follows the model id until it is ticked: " + seenBoxes);
    const nf2 = await newForm(1);
    nf2.type("z-ai/glm");
    ok(nf2.box.checked === true, "and stays ticked for a provider without such a rule");
    window.__cmConfig = saved;
  }

  // A keyless provider's card: "not needed" instead of MISSING, the warning
  // off this computer, test and fetch models enabled.
  {
    const saved = window.__cmConfig.providers;
    window.__cmConfig = Object.assign({}, window.__cmConfig, { providers: saved.concat([
      { id: "ollama", baseUrl: "http://192.168.1.20:11434", locked: false, keyOk: true, noKey: true, noKeyRemote: true, keySource: "none",
        effort: ["low", "medium", "high", "xhigh", "max"], context: "128k", models: [{ id: "qwen3.5:4b", alias: "claude-qwen3.5:4b", listedAs: ["claude-qwen3.5:4b"],
          name: "qwen3.5:4b", description: "", vision: true, thinking: true, webSearch: true, context: "128k", effortDefault: "xhigh", badge: "",
          agent: false, agentName: "", agentDescription: "", agentPrompt: "" }] }]) });
    modelsItem.click();
    await sleep(120);
    const pk = document.querySelector(".cdbx-panel");
    const kc = Array.from(pk.querySelectorAll(".cdbx-models-card")).find((c) => /^ollama/.test(c.querySelector(".cdbx-id").textContent));
    const ks = kc && kc.querySelector(".cdbx-state");
    ok(!!ks && /^API key: not needed/.test(ks.textContent) && !ks.classList.contains("cdbx-models-warn") && !/MISSING/.test(kc.textContent),
       "a keyless provider's card says the key is not needed, not MISSING: " + (ks && ks.textContent));
    const kw = kc && kc.querySelector(".cdbx-models-nokey-remote");
    ok(!!kw && kw.textContent === "This endpoint is not on this computer: requests to it go out without a key.", "and warns that requests go out without a key");
    ok(/128k context/.test(kc.textContent), "the model line names its 128k context");
    // A model added on that card with the 128k size: the page's own payload
    // (recorded by the fake bridge) goes through the real bridge and main
    // handlers in the Node half of this harness.
    kc.querySelector(".cdbx-models-add").click();
    await sleep(30);
    const kmf = kc.querySelector(".cdbx-models-form-model-new");
    const kmi = kmf.querySelectorAll("input.cdbx-input");
    kmi[0].value = "qwen3.5:4b";
    const kctx = kmf.querySelectorAll("select")[1];
    ok(kctx.value === "128k", "on a 128k provider the model form preselects 128k: " + kctx.value);
    Array.from(kmf.querySelectorAll("button")).find((b) => b.textContent === "Add model").click();
    await sleep(60);
    const kt = Array.from(kc.querySelectorAll("button")).find((b) => b.textContent === "test");
    ok(!!kt && !kt.disabled && /no key needed/.test(kt.title), "test is usable, its title says no key is needed: " + (kt && kt.title));
    window.__cmWrites = [];
    kt.click();
    await sleep(40);
    ok(window.__cmWrites.indexOf("test:ollama") >= 0, "and calls the bridge (no key required)");
    window.__cmConfig = Object.assign({}, window.__cmConfig, { providers: saved });
  }
  // On, the forwarder still starting: a neutral line, not a warning.
  window.__cmConfig = Object.assign({}, window.__cmConfig, { routing: { ok: false, starting: true, reason: "the local forwarder is starting" } });
  modelsItem.click();
  await sleep(120);
  {
    const ps = document.querySelector(".cdbx-panel");
    const note = ps && ps.querySelectorAll(".cdbx-models-status .cdbx-models-routing");
    ok(ps.querySelector(".cdbx-models-status .cdbx-state").textContent === "On - 2 models from 2 providers; they are listed once the local forwarder has started",
       "routing starting: the status line agrees: " + ps.querySelector(".cdbx-models-status .cdbx-state").textContent);
    ok(!!note && note.length === 1 && !note[0].classList.contains("cdbx-models-warn") && /is starting/.test(note[0].textContent) &&
       !/not listed/.test(note[0].textContent), "routing starting: a neutral note, not a warning: " + (note && note[0] && note[0].textContent));
  }
  // On, but routing unavailable (another gateway in the session env): the
  // reason in plain words, as a warning, instead of the forwarder sentence.
  window.__cmConfig = Object.assign({}, window.__cmConfig, { routing: { ok: false,
    reason: "another gateway is configured: ANTHROPIC_BASE_URL points to https://llm.corp.example" } });
  modelsItem.click();
  await sleep(120);
  {
    const pr = document.querySelector(".cdbx-panel");
    const note = pr && pr.querySelectorAll(".cdbx-models-status .cdbx-models-routing");
    ok(!!note && note.length === 1 && note[0].classList.contains("cdbx-models-warn") &&
       note[0].textContent === "These models are not listed right now: another gateway is configured: ANTHROPIC_BASE_URL points to https://llm.corp.example." &&
       !/local forwarder inside this app/.test(pr.textContent),
       "routing unavailable: the panel says why, as a warning: " + (note && note[0] && note[0].textContent));
    ok(pr.querySelector(".cdbx-models-status .cdbx-state").textContent === "On, but not listed right now - 2 models from 2 providers configured; the note below says why",
       "routing unavailable: the status line no longer says the models are in the picker: " + pr.querySelector(".cdbx-models-status .cdbx-state").textContent);
    const limU = pr.querySelectorAll(".cdbx-models-limits li");
    ok(limU.length === 4 && limU[1].textContent === window.__cmLimits[1], "routing unavailable: the limits note is still shown");
  }
  // Off but configured: the switch is off, a warning says nothing on the page is in use, and the switch turns it on.
  window.__cmConfig = Object.assign({}, window.__cmConfig, { enabled: false, routing: { ok: false, reason: "" } });
  window.__customModelsCalls = [];
  modelsItem.click();
  await sleep(120);
  {
    const p2 = document.querySelector(".cdbx-panel");
    const sw = p2 && p2.querySelector(".cdbx-models-status .cdbx-switch");
    const off = p2 && p2.querySelector(".cdbx-models-status .cdbx-models-off");
    ok(!!sw && sw.getAttribute("aria-checked") === "false" && !sw.disabled, "off: the switch is off and usable");
    ok(!!off && /Nothing on this page is in use while the switch is off/.test(off.textContent), "off: the row warns that nothing on the page is in use");
    ok(/^Off - 2 models configured but not listed/.test(p2.querySelector(".cdbx-state").textContent), "off: the state line says so");
    ok(!p2.querySelector(".cdbx-models-routing"), "off: no routing note");
    const limO = p2.querySelectorAll(".cdbx-models-limits li");
    ok(limO.length === 4 && Array.from(limO).every((li, i) => li.textContent === window.__cmLimits[i]), "switch off: the limits note is shown all the same");
    if (sw) { sw.click(); await sleep(60); }
    ok(window.__customModelsCalls.length === 1 && window.__customModelsCalls[0] === true, "off: the switch calls customModelsSet(true) once: " + JSON.stringify(window.__customModelsCalls));
  }
  // Nothing configured: the switch cannot turn on, and says why.
  window.__cmConfig = Object.assign({}, window.__cmConfig, { enabled: false, configured: false, models: 0, providers: [] });
  modelsItem.click();
  await sleep(120);
  {
    const p3 = document.querySelector(".cdbx-panel");
    const sw = p3 && p3.querySelector(".cdbx-models-status .cdbx-switch");
    ok(!!sw && sw.disabled && /Add a provider and a model first/.test(sw.title), "empty: the switch is disabled and says what is missing");
    ok(!p3.querySelector(".cdbx-models-off") && !p3.querySelector(".cdbx-models-reload"), "empty: no off warning, no reload button");
    const firstSec = p3.querySelector(".cdbx-sec-t");
    ok(!!firstSec && firstSec.textContent === "Providers" && !!p3.querySelector(".cdbx-models-add-provider"),
       "empty: Add a provider sits right under the switch, before the app-wide choices");
  }
}

async function shortcutsPanel(featuresItem, shortcutsItem) {
  // Verify the Community Features inline link navigates to Settings -> Extra -> Custom Shortcuts.
  featuresItem.click();
  await sleep(120);
  {
    const fpanel = document.querySelector(".cdbx-panel");
    const link = fpanel && Array.from(fpanel.querySelectorAll(".cdbx-link"))
      .find(function (b) { return b.textContent === "Settings > Extra > Custom Shortcuts"; });
    ok(!!link, "Community Features renders the Custom Shortcuts deep link");
    if (link) {
      link.click();
      await sleep(120);
      const hp = document.querySelector(".cdbx-panel .cdbx-h1");
      ok(!!hp && hp.textContent === "Custom Shortcuts",
         "clicking the Community link opens the Custom Shortcuts panel");
    }
  }

  shortcutsItem.click();
  await sleep(140);
  const panel = document.querySelector(".cdbx-panel");
  ok(!!panel, "the Custom Shortcuts panel is mounted");
  if (!panel) return;
  ok(panel.querySelector(".cdbx-h1").textContent === "Custom Shortcuts",
     "panel h1 is Custom Shortcuts");
  headlineContract(panel, "Custom Shortcuts page");

  const sw = panel.querySelector(".cdbx-sc-status .cdbx-switch");
  ok(!!sw && sw.getAttribute("aria-checked") === "false", "master switch starts off");
  const pills = Array.from(panel.querySelectorAll("[data-keyboard-shortcut-input]"));
  ok(pills.length === 5, "renders 5 shortcut recorder pills (" + pills.length + ")");
  ok(!!panel.querySelector(".cdbx-sc-sess") &&
     panel.querySelectorAll(".cdbx-sc-cli-row code").length === 5,
     "renders Linux session note and 5 CLI trigger commands");
  const cancelRow = panel.querySelector('[data-sc-action="cancelQuickWrite"]');
  const cancelScope = cancelRow && cancelRow.querySelector(".cdbx-sc-scope");
  ok(!!cancelScope && cancelScope.disabled && cancelScope.options.length === 1 && cancelScope.value === "global" &&
     /sway gives apps no Global keys/.test(cancelRow.textContent),
     "Cancel Quick write offers Global only and shows the desktop's note");
  ok(panel.querySelector(".cdbx-sc-reset").disabled, "a fixed Global scope alone leaves nothing to reset");

  // Click Voice mode pill to enter recording mode and test reserved rejection + valid bind.
  const voiceRow = panel.querySelector('[data-sc-action="voiceMode"]');
  const voicePill = voiceRow && voiceRow.querySelector("[data-keyboard-shortcut-input]");
  ok(!!voicePill, "Voice mode recorder pill exists");
  if (voicePill) {
    voicePill.click();
    await sleep(30);
    ok(voicePill.classList.contains("cdbx-sc-recording") &&
       window.__scRecCalls.slice(-1)[0] === true,
       "clicking the pill enters recording mode and notifies main");

    voicePill.dispatchEvent(new KeyboardEvent("keydown", { key: "c", code: "KeyC", ctrlKey: true, bubbles: true, cancelable: true }));
    await sleep(50);
    const errNode = voiceRow.querySelector(".cdbx-sc-err");
    ok(!!errNode && /reserved/i.test(errNode.textContent) && voicePill.classList.contains("cdbx-sc-bad"),
       "reserved chord shows inline error without losing recording state");

    voicePill.dispatchEvent(new KeyboardEvent("keydown", { key: "V", code: "KeyV", ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true }));
    await sleep(80);
  }

  const voiceRowAfter = panel.querySelector('[data-sc-action="voiceMode"]');
  const voicePillAfter = voiceRowAfter && voiceRowAfter.querySelector("[data-keyboard-shortcut-input]");
  const swAfter = panel.querySelector(".cdbx-sc-status .cdbx-switch");
  ok(!!voicePillAfter && voicePillAfter.querySelector(".cdbx-sc-pill-text").textContent === "Ctrl+Shift+V" &&
     !voicePillAfter.classList.contains("cdbx-sc-recording") &&
     swAfter && swAfter.getAttribute("aria-checked") === "true",
     "valid chord updates pill text to Ctrl+Shift+V and turns custom shortcuts on");

  const scopeSel = voiceRowAfter && voiceRowAfter.querySelector(".cdbx-sc-scope");
  if (scopeSel) {
    window.__scState.actions[0].globalStatus = { registered: false, reason: "owned", owner: "KWin: Expose <b>" };
    scopeSel.value = "global";
    scopeSel.dispatchEvent(new Event("change", { bubbles: true }));
    await sleep(80);
    const voiceRowScope = panel.querySelector('[data-sc-action="voiceMode"]');
    ok(voiceRowScope && voiceRowScope.querySelector(".cdbx-sc-scope").value === "global",
       "scope selector persists global mode");
    ok(voiceRowScope && /Ctrl\+Shift\+V is taken by KWin: Expose <b>\. Pick another key, or free it in System Settings > Shortcuts; in-app trigger still works\./.test(voiceRowScope.textContent) &&
       !/registered with the desktop/.test(voiceRowScope.textContent),
       "a key the desktop owns: the row names the owner and does not say registered");
  }

  const clearBtn = panel.querySelector('[data-sc-action="voiceMode"] .cdbx-sc-clear');
  ok(!!clearBtn, "inline clear button appears once a shortcut is bound");
  if (clearBtn) {
    clearBtn.click();
    await sleep(80);
    const rowCleared = panel.querySelector('[data-sc-action="voiceMode"]');
    ok(rowCleared && rowCleared.querySelector(".cdbx-sc-pill-text").textContent === "Click to record" &&
       !rowCleared.querySelector(".cdbx-sc-clear"),
       "clicking clear removes the binding and hides the clear button");
  }

  // Flip switch back off so default state stays clean for subsequent checks.
  const swReset = panel.querySelector(".cdbx-sc-status .cdbx-switch");
  if (swReset && swReset.getAttribute("aria-checked") === "true") {
    swReset.click();
    await sleep(60);
  }
}

// The section "Quick write keys" (issue #394). window.__hold is what main's holdState()
// answers; its sentences are tested in test-custom-shortcuts.mjs.
async function holdKeysSection(otherItem, shortcutsItem) {
  const row = function (id, key, more) { return Object.assign({ id: id, title: { dictate: "Dictate", talk: "Speak", card: "Type" }[id], key: key, isDefault: true, own: false, draft: false, locked: false, editable: true, canReset: false, note: "Hold this key.", error: "" }, more); };
  const base = function (more) { return Object.assign({ provider: "extra", desktop: "sway", editable: true, confirm: false, line: "", asking: false, dirty: false, message: null, looked: true, rows: [row("dictate", "Right Ctrl"), row("talk", "Right Ctrl + Right Shift"), row("card", "Right Alt")] }, more); };
  const show = async function (hold) { window.__hold = hold; otherItem.click(); await sleep(60); shortcutsItem.click(); await sleep(100); return document.querySelector(".cdbx-panel"); };
  const at = function (id) { return document.querySelector('[data-sc-action="hold-' + id + '"]'); };
  const pill = function (id) { return at(id).querySelector(".cdbx-sc-pill"); };
  const text = function (id) { return at(id).querySelector(".cdbx-sc-pill-text").textContent; };
  const err = function (id) { const e = at(id).querySelector(".cdbx-sc-err, .cdbx-sc-warn"); return e.style.display === "none" ? "" : e.textContent; };
  const key = function (type, k, code, more) { const ev = new KeyboardEvent(type, Object.assign({ key: k, code: code, bubbles: true, cancelable: true }, more)); (document.activeElement || document.body).dispatchEvent(ev); return ev; };
  const tap = function (k, code) { key("keydown", k, code); key("keyup", k, code); };

  let panel = await show(null);
  ok(!!panel && !panel.querySelector(".cdbx-sc-hold"), "no adapter: no Quick write rows");
  panel = await show(base());
  ok(Array.from(panel.querySelectorAll(".cdbx-sec-t")).some(function (n) { return n.textContent === "Quick write keys"; }) && text("dictate") === "Right Ctrl (default)" && pill("card").getAttribute("aria-label") === "Quick write key for Type: Right Alt (default)",
     "three rows with the key in use, the default marked, a name for screen readers");
  ok(panel.querySelector(".cdbx-sc-status .cdbx-switch").getAttribute("aria-checked") === "false" && pill("dictate").getAttribute("tabindex") === "0", "they do not depend on the master switch");
  // What a recording hands to main, key by key.
  window.__scRecCalls = [];
  const record = async function (id, fn) { window.__holdCalls = []; pill(id).focus(); pill(id).click(); await sleep(10); fn(); await sleep(60); return JSON.stringify(window.__holdCalls); };
  ok(await record("dictate", function () { tap("Control", "ControlRight"); }) === '[["dictate","RightCtrl"]]', "a lone Right Ctrl is a key: " + JSON.stringify(window.__holdCalls));
  ok(JSON.stringify(window.__scRecCalls) === "[true,false]", "recording is announced and ended: " + JSON.stringify(window.__scRecCalls));
  ok(document.activeElement === pill("dictate"), "the focus stays on the row");
  ok(await record("dictate", function () { tap("Control", "ControlLeft"); }) === '[["dictate","LeftCtrl"]]', "left and right are told apart");
  ok(await record("talk", function () { key("keydown", "Shift", "ShiftRight"); key("keydown", "Control", "ControlRight"); key("keyup", "Shift", "ShiftRight"); key("keyup", "Control", "ControlRight"); }) === '[["talk","RightShift+RightCtrl"]]', "two modifiers, at the first release, once: " + JSON.stringify(window.__holdCalls));
  ok(await record("card", function () { tap("AltGraph", "AltRight"); }) === '[["card","RightAlt"]]', "AltGr is Right Alt");
  ok(await record("card", function () { tap("F8", "F8"); }) === '[["card","F8"]]', "a function key");
  ok(await record("card", function () { tap("ContextMenu", "ContextMenu"); }) === '[["card","Menu"]]', "the Menu key");
  ok(await record("card", function () { key("keydown", "Control", "ControlLeft"); key("keydown", "d", "KeyD", { ctrlKey: true }); key("keyup", "d", "KeyD"); }) === '[["card","LeftCtrl+D"]]', "a combination, for the desktops that take one");
  ok(await record("card", function () { key("keyup", "Enter", "Enter"); tap("d", "KeyD"); }) === '[["card","D"]]' && /for typing/.test(err("card")) && pill("card").classList.contains("cdbx-sc-recording"), "a refused key: main's reason, and the recorder waits for another");
  window.__holdCalls = [];
  key("keydown", "Escape", "Escape"); await sleep(20);
  ok(!pill("card").classList.contains("cdbx-sc-recording") && !window.__holdCalls.length && text("card") === "Right Alt (default)" && document.activeElement === pill("card"), "Escape cancels, the focus stays");
  ok(await record("card", function () { key("keydown", "Backspace", "Backspace"); }) === '[["card",""]]', "Backspace: back to the default");
  pill("card").focus(); key("keydown", "Enter", "Enter"); await sleep(10);
  ok(pill("card").classList.contains("cdbx-sc-recording"), "Enter starts it from the keyboard");
  await sleep(5200);
  ok(/^No key arrived\. Your desktop may be using that key\.$/.test(err("card")), "nothing arrives for 5 s: it says so");
  pill("card").blur(); await sleep(20);
  ok(!pill("card").classList.contains("cdbx-sc-recording") && window.__scRecCalls[window.__scRecCalls.length - 1] === false, "leaving the row ends the recording");
  // The focus went elsewhere while main looked at a key that it then refuses.
  await show(base());
  window.__holdCalls = []; pill("card").focus(); pill("card").click(); await sleep(10); tap("d", "KeyD"); pill("card").blur(); await sleep(60);
  ok(JSON.stringify(window.__holdCalls) === '[["card","D"]]' && /for typing/.test(err("card")) && !pill("card").classList.contains("cdbx-sc-recording") && window.__scRecCalls[window.__scRecCalls.length - 1] === false && !key("keydown", "x", "KeyX").defaultPrevented, "a refused key after the focus left: the recorder ends and lets the page's keys go");
  // Own, refused, locked.
  panel = await show(base({ rows: [row("dictate", "F8", { isDefault: false, own: true, canReset: true, note: "Your own key." }), row("talk", "F9", { isDefault: false, error: 'F9 is already used by your Hyprland configuration ("users-sub <b>" in the submap "resize"). Pick another key.' }), row("card", "Right Alt", { locked: true, editable: false })] }));
  window.__holdCalls = [];
  ok(text("dictate") === "F8" && err("talk") === 'F9 is already used by your Hyprland configuration ("users-sub <b>" in the submap "resize"). Pick another key.' && pill("talk").classList.contains("cdbx-sc-bad") && at("dictate").querySelector(".cdbx-sc-clear") && !at("talk").querySelector(".cdbx-sc-clear"), "an own key can be taken back, a refused one says why, whole and as plain text");
  pill("card").click(); await sleep(20);
  ok(!pill("card").classList.contains("cdbx-sc-recording") && pill("card").getAttribute("aria-disabled") === "true" && /locked in \.jsonc/.test(at("card").textContent), "a locked row does not record");
  ok(!panel.querySelector(".cdbx-sc-reset").disabled, "Reset all is there for the hold keys alone");
  at("dictate").querySelector(".cdbx-sc-clear").click(); await sleep(60);
  ok(JSON.stringify(window.__holdCalls) === '[["dictate",""]]', "x: back to the default");
  // Read only and absent.
  await show(base({ provider: "anthropic", editable: false, line: "Anthropic's version runs here.", rows: [row("dictate", "Right Ctrl", { editable: false }), row("talk", "Off", { isDefault: false, editable: false }), row("card", "Right Alt", { editable: false })] }));
  ok(/Anthropic's version runs here/.test(document.querySelector(".cdbx-sc-hold-line").textContent) && document.querySelectorAll('.cdbx-sc-hold .cdbx-sc-pill[aria-disabled="true"]').length === 3, "Anthropic's version: the keys, read only, and where they are set");
  panel = await show(base({ provider: "anthropic", editable: false, stored: true, line: "Anthropic's version runs here.", rows: [row("dictate", "Right Ctrl", { editable: false, own: true, canReset: true }), row("talk", "Off", { isDefault: false, editable: false }), row("card", "Right Alt", { editable: false })] }));
  window.__holdCalls = [];
  ok(!panel.querySelector(".cdbx-sc-reset").disabled && at("dictate").querySelector(".cdbx-sc-clear").getAttribute("aria-label") === "Remove your own key for Dictate" && !at("card").querySelector(".cdbx-sc-clear"), "a stored key of the user's own can be removed there");
  at("dictate").querySelector(".cdbx-sc-clear").click(); await sleep(60);
  ok(JSON.stringify(window.__holdCalls) === '[["dictate",""]]', "... with the x");
  panel = await show(base({ provider: "none", editable: false, stored: true, line: "Quick write is not available on this desktop.", rows: [] }));
  ok(!panel.querySelector(".cdbx-sc-reset").disabled, "... also by Reset all, where there are no rows");
  await show(base({ provider: "none", editable: false, line: "Quick write is not available on this desktop.", rows: [] }));
  ok(!document.querySelector(".cdbx-sc-hold") && /not available on this desktop/.test(document.querySelector(".cdbx-sc-hold-line").textContent), "nobody serves it: one line");
  // GNOME: Apply, and the page follows until the window is answered.
  window.__holdCalls = [];
  panel = await show(base({ desktop: "GNOME", confirm: true, dirty: true, rows: [row("dictate", "F2", { isDefault: false, draft: true, note: "Not applied yet." }), row("talk", "F9"), row("card", "F7")] }));
  const apply = panel.querySelector(".cdbx-sc-hold-apply");
  ok(!!apply && apply.textContent === "Apply (GNOME asks once)", "GNOME: one button for all changes");
  apply.click(); await sleep(60);
  ok(JSON.stringify(window.__holdCalls) === '["apply"]' && /^Waiting for GNOME's window/.test(document.querySelector(".cdbx-sc-hold-apply").textContent) && document.querySelector(".cdbx-sc-hold-apply").getAttribute("aria-disabled") === "true", "... it waits for GNOME's window");
  window.__hold = base({ desktop: "GNOME", confirm: true, message: { text: "Done.", bad: false }, rows: [row("dictate", "F3", { isDefault: false }), row("talk", "F9"), row("card", "F7")] });
  await sleep(1300);
  ok(text("dictate") === "F3" && !document.querySelector(".cdbx-sc-hold-apply") && document.querySelector('.cdbx-sc-hold-bar [role="status"]').textContent === "Done.", "... and shows what became of it by itself");
  // Not looked at yet: a second, passive question.
  window.__holdReads = 0;
  await show(base({ looked: false, editable: false }));
  ok(window.__holdReads === 1, "a desktop nobody looked at yet is looked at once: " + window.__holdReads);

  // While a row records, main and the helper hold every Quick write key back. That has to
  // end with the recording: alone, and with custom_shortcuts_page.js in the page, which
  // is there when Custom Shortcuts is on and looks at the focus.
  const calls = function () { return JSON.stringify(window.__scRecCalls); };
  const over = function () { return window.__scRecCalls.length > 0 && window.__scRecCalls[window.__scRecCalls.length - 1] === false; };
  const actionPill = function () { return document.querySelector('[data-sc-action="voiceMode"] .cdbx-sc-pill'); };
  for (const both of [false, true]) {
    const tag = both ? "Custom Shortcuts on: " : "Custom Shortcuts off: ";
    if (both) ok(/installed/.test((0, eval)(window.__scPageJs)), "custom_shortcuts_page.js runs in this page");
    await show(base()); window.__scRecCalls = [];
    pill("dictate").focus(); await sleep(20);
    ok(calls() === "[]", tag + "a row that only has the focus records nothing: " + calls());
    await record("dictate", function () { tap("F8", "F8"); }); await sleep(300);
    ok(over() && document.activeElement === pill("dictate"), tag + "a recorded key, the row is drawn again and has the focus: nothing is held back: " + calls());
    pill("dictate").blur(); window.__scRecCalls = []; pill("dictate").focus(); await sleep(20);
    ok(window.__scRecCalls.indexOf(true) < 0, tag + "coming back to that row holds nothing back: " + calls());
    pill("dictate").click(); await sleep(10); key("keydown", "Escape", "Escape"); await sleep(300);
    ok(over(), tag + "Escape, the focus stays: over: " + calls());
    // The page is replaced or closed under a recording.
    window.__scRecCalls = []; pill("card").click(); await sleep(20);
    ok(window.__scRecCalls[window.__scRecCalls.length - 1] === true, tag + "a click records");
    at("card").remove(); await sleep(350);
    ok(over(), tag + "the row is taken out of the page while it records: over at once: " + calls());
    await show(base()); window.__scRecCalls = []; pill("card").click(); await sleep(20); window.dispatchEvent(new Event("pagehide")); await sleep(20);
    ok(over(), tag + "the page goes away while it records: over: " + calls());
    // The rows of the other shortcuts, the same.
    await show(base()); window.__scRecCalls = []; actionPill().focus(); await sleep(20);
    ok(calls() === "[]", tag + "an action's row that only has the focus records nothing: " + calls());
    actionPill().click(); await sleep(20); ok(window.__scRecCalls[window.__scRecCalls.length - 1] === true, tag + "... a click does");
    actionPill().remove(); await sleep(350); ok(over(), tag + "... taken out of the page: over: " + calls());
    await show(base()); window.__scRecCalls = []; actionPill().click(); await sleep(20); key("keydown", "Escape", "Escape"); await sleep(300);
    ok(over(), tag + "... Escape: over: " + calls());
  }
  // The key is fine, the file cannot be written: main has given the keys back.
  await show(base()); window.__holdStore = false; await record("card", function () { tap("F8", "F8"); }); window.__holdStore = true;
  ok(over() && !pill("card").classList.contains("cdbx-sc-recording") && err("card") === "The settings file cannot be written.", "a key that cannot be stored ends the recording, with the reason: " + err("card"));
  // A hidden page, with and without an event, and the limit of 60 s, for both kinds of rows.
  const setT = window.setTimeout; let hidden = false;
  Object.defineProperty(document, "hidden", { configurable: true, get: function () { return hidden; } });
  for (const which of ["Quick write row", "action row"]) {
    const start = async function () { await show(base()); window.__scRecCalls = []; const p = which === "action row" ? actionPill() : pill("card"); p.click(); await sleep(20); return p; };
    let p = await start(); hidden = true; document.dispatchEvent(new Event("visibilitychange")); await sleep(20);
    ok(over() && !p.classList.contains("cdbx-sc-recording"), which + ": the page is hidden: over: " + calls()); hidden = false;
    p = await start(); hidden = true; await sleep(350); ok(over() && !p.classList.contains("cdbx-sc-recording"), which + ": hidden without an event: over: " + calls()); hidden = false;
    window.setTimeout = function (f, ms) { return setT(f, ms === 60000 ? 60 : ms); }; p = await start(); await sleep(120); window.setTimeout = setT;
    ok(over() && !p.classList.contains("cdbx-sc-recording") && !key("keydown", "x", "KeyX").defaultPrevented, which + ": after 60 s it is over: " + calls());
  }
  delete document.hidden;
  // Upstream's own recorders record while they have the focus.
  const theirs = document.body.appendChild(document.createElement("div")); theirs.tabIndex = 0; theirs.setAttribute("data-keyboard-shortcut-input", "");
  window.__scRecCalls = []; theirs.focus(); await sleep(20); ok(calls() === "[true]", "an input of Anthropic's records while it has the focus: " + calls());
  theirs.remove(); await sleep(350); ok(over(), "... until it is taken out of the page: " + calls());
  window.__hold = null;
}

async function flagsPanel(flagsItem) {
  flagsItem.click();
  await sleep(140);
  const panel = document.querySelector(".cdbx-panel");
  ok(!!panel, "the Anthropic Features panel is mounted");
  if (!panel) return;
  ok(panel.querySelector(".cdbx-h1").textContent === "Anthropic Features",
     "the heading spells the full name out even though the nav row says Anthropic: " +
     panel.querySelector(".cdbx-h1").textContent);
  ok(!panel.querySelector(".cdbx-switch[aria-label=\"open files with Ctrl+P from a quick-open box over the Files panel\"]"),
     "our own switches stayed behind in Community Features");

  // The restart notice speaks only for these flags, which is why it lives here.
  const notice = panel.querySelector(".cdbx-notice");
  ok(!!notice, "the restart notice is in this panel");
  if (notice) {
    ok(notice.textContent.indexOf("require a restart of Claude Desktop") >= 0,
       "and says a restart is needed");
    const restart = notice.querySelector(".cdbx-btn");
    ok(!!restart && restart.textContent === "Restart now", "with the Restart now button");
    if (restart) {
      restart.click();
      await sleep(40);
      ok(window.__relaunchCalls === 1,
         "clicking it calls appRelaunch exactly once (" + window.__relaunchCalls + ")");
    }
  }

  // --- the flag list itself
  const rows = function () { return Array.from(panel.querySelectorAll(".cdbx-list .cdbx-row")); };
  const ids = function () {
    return rows().map(function (r) { return r.querySelector(".cdbx-id").textContent; });
  };
  ok(ids().join(",") === "1001,1002,1003",
     "every catalog entry got a row, in catalog order: " + ids().join(","));
  const first = rows()[0];
  ok(first.querySelector(".cdbx-state").textContent.indexOf("not in your account") >= 0,
     "a flag the account payload does not carry says so: " +
     first.querySelector(".cdbx-state").textContent);
  ok(rows()[1].querySelector(".cdbx-switch").getAttribute("aria-checked") === "true",
     "a flag the account has on renders on");

  // Value-carrying flags are a read-only chip: a bare true would replace the
  // server's value with something meaningless.
  const valueRow = rows()[2];
  ok(!!valueRow.querySelector(".cdbx-value"), "a value flag renders its value as a chip");
  ok(!valueRow.querySelector(".cdbx-switch"), "and gets no switch at all");
  ok(valueRow.querySelector(".cdbx-state").textContent.indexOf("read-only here") >= 0,
     "the state line says why");

  first.querySelector(".cdbx-switch").click();
  await sleep(60);
  ok(window.__flagCalls.length === 1 && window.__flagCalls[0] === "1001=true",
     "flipping a flag writes it once: " + JSON.stringify(window.__flagCalls));
  ok(!!first.querySelector(".cdbx-clear"), "and the clear-override affordance appears");

  // --- the filter, over ids and notes both
  await type("imagine");
  ok(ids().join(",") === "1002", "the filter matches a note: " + ids().join(","));
  await type("1003");
  ok(ids().join(",") === "1003", "and an id: " + ids().join(","));
  await type("no such flag");
  ok(ids().length === 0 &&
     panel.querySelector(".cdbx-list .cdbx-empty").textContent === "No flag matches that filter.",
     "a needle nothing matches gets the empty state");
  await type("");
  ok(ids().length === 3, "clearing the filter brings every flag back");

  // Only the .jsonc is linked: it is the config file a human edits, and the one
  // whose hand-set flag ids win over this page. The .json the switches are
  // persisted to is internal bookkeeping and is deliberately not advertised.
  const fileRows = panel.querySelectorAll(".cdbx-pathrow");
  ok(fileRows.length === 1, "the panel links exactly one file (" + fileRows.length + ")");
  if (fileRows.length === 1) {
    const shown = fileRows[0].querySelector(".cdbx-pathlink").textContent;
    ok(shown.endsWith("claude-desktop-extra.jsonc"), "and it is the .jsonc: " + shown);
    ok(/win over this page/.test(fileRows[0].textContent),
       "worded as what that file does, not as where the switches are saved: " + fileRows[0].textContent);
    const seen = window.__revealCalls.length;
    fileRows[0].querySelector(".cdbx-pathbtn").click();
    await sleep(40);
    ok(window.__revealCalls[seen] === "config-jsonc:folder",
       "its folder button works: " + window.__revealCalls.join(","));
  }
  ok(!Array.from(panel.querySelectorAll(".cdbx-pathlink"))
      .some(function (a) { return a.textContent.endsWith("claude-desktop-extra.json"); }),
     "the internal .json is not linked anywhere in the panel");
}

// The Deployment panel: the 1P/3P switch writes the persisted deploymentMode and
// the managed-settings keys are rendered from the catalog the main process sends.
// The fixture below runs in 1P with a stored gateway config, which is exactly the
// state where the switch matters.
async function deployPanel(deployItem) {
  deployItem.click();
  await sleep(140);
  const panel = document.querySelector(".cdbx-panel");
  ok(!!panel, "the Deployment panel is mounted");
  if (!panel) return;

  // --- the mode switch
  const seg = panel.querySelectorAll(".cdbx-seg-b");
  ok(seg.length === 2, "the mode switch offers exactly 1P and 3P (" + seg.length + ")");
  ok(seg[0].textContent === "1P" && seg[1].textContent === "3P", "labelled 1P and 3P");
  ok(seg[0].getAttribute("aria-pressed") === "true",
     "the pressed side is the mode the next start will use");
  ok(panel.textContent.indexOf("Running now: Personal") >= 0, "the running mode is stated");
  ok(!!panel.querySelector(".cdbx-notice.cdbx-hide"),
     "the restart notice is hidden while the running and next modes agree");

  seg[1].click();
  await sleep(80);
  ok(window.__deployCalls.indexOf("mode:3p") >= 0, "clicking 3P persists deploymentMode=3p");
  ok(seg[1].getAttribute("aria-pressed") === "true" && seg[0].getAttribute("aria-pressed") === "false",
     "the switch moves to 3P");
  const notice = panel.querySelector(".cdbx-notice");
  ok(notice && !notice.classList.contains("cdbx-hide"),
     "and the restart notice appears, because the running session is still 1P");
  ok(!!panel.querySelector(".cdbx-notice .cdbx-btn"), "with a restart button");

  // --- undoing the mode choice: the same "clear" the Features panel offers for a
  //     flag override. Without it, one click on 1P/3P is permanent.
  let modeClear = panel.querySelector(".cdbx-mode .cdbx-clear");
  ok(!!modeClear, "the mode switch has a clear chip");
  ok(!modeClear.classList.contains("cdbx-hide"),
     "shown, because this fixture has a saved deploymentMode");
  modeClear.click();
  await sleep(60);
  ok(window.__deployCalls.indexOf("mode:clear") >= 0,
     "clicking it clears the persisted key rather than writing another mode: " +
     window.__deployCalls.join(","));
  ok(modeClear.classList.contains("cdbx-hide"),
     "and it hides itself, because there is nothing left to clear");
  ok(panel.querySelector(".cdbx-state").textContent.indexOf("deploymentMode") < 0,
     "the next-start line stops citing a saved choice");

  // --- keys: rendered from the catalog, grouped, and provider-filtered
  const rows = panel.querySelectorAll(".cdbx-sections .cdbx-row");
  ok(rows.length >= 4, "the configuration keys are rendered (" + rows.length + ")");
  const keyOf = (row) => row.querySelector(".cdbx-id").textContent;
  const keys = Array.from(rows).map(keyOf);
  ok(keys.indexOf("inferenceGatewayBaseUrl") >= 0,
     "the stored provider's own keys are shown: " + keys.join(","));
  ok(keys.indexOf("inferenceVertexProjectId") < 0,
     "another provider's keys stay hidden until it is selected");
  const check = panel.querySelector(".cdbx-check input");
  check.click();
  await sleep(40);
  ok(Array.from(panel.querySelectorAll(".cdbx-sections .cdbx-row")).map(keyOf)
       .indexOf("inferenceVertexProjectId") >= 0,
     "\"show every provider\" brings them back");
  check.click();
  await sleep(40);

  // --- a boolean writes through
  const chat = Array.from(panel.querySelectorAll(".cdbx-sections .cdbx-row"))
    .find(function (r) { return keyOf(r) === "chatTabEnabled"; });
  ok(!!chat, "a boolean key row exists");
  const sw = chat.querySelector(".cdbx-switch");
  ok(sw.getAttribute("aria-checked") === "false", "an unset boolean reads as off");
  ok(chat.textContent.indexOf("not set") >= 0, "and says so, with the upstream default");
  sw.click();
  await sleep(60);
  ok(window.__deployCalls.indexOf("set:chatTabEnabled=true") >= 0, "clicking it writes the key");
  ok(sw.getAttribute("aria-checked") === "true", "the switch follows");
  ok(!!chat.querySelector(".cdbx-clear"), "a clear chip appears once the key is set");

  // --- the batch undo, for a handful of toggles set by mistake
  const clearAll = panel.querySelector(".cdbx-sec-act");
  ok(!!clearAll, "the configuration section has a clear-all button");
  ok(!clearAll.classList.contains("cdbx-hide"), "shown, because keys are set");
  headlineContract(panel, "Deployment page");
  const count = panel.querySelector(".cdbx-sec-h .cdbx-sec-n").textContent;
  ok(/^\d+ set$/.test(count), "next to how many keys are set: " + count);
  clearAll.click();
  await sleep(40);
  ok(window.__deployCalls.indexOf("clear") < 0,
     "one click does NOT clear anything - it arms the button");
  ok(/click again/.test(clearAll.textContent) && clearAll.classList.contains("cdbx-armed"),
     "which the label and the styling say: " + clearAll.textContent);
  clearAll.click();
  await sleep(60);
  ok(window.__deployCalls.indexOf("clear") >= 0, "the second click clears");

  // --- a stored enum value the catalog does not list stays visible and replaceable
  const staleRow = Array.from(panel.querySelectorAll(".cdbx-sections .cdbx-row"))
    .find(function (r) { return keyOf(r) === "inferenceGatewayAuthScheme"; });
  const staleSel = staleRow && staleRow.querySelector("select.cdbx-select");
  ok(!!staleSel && staleSel.value === "auto" && /auto \(not accepted by this build\)/.test(staleSel.selectedOptions[0].textContent) &&
     Array.from(staleSel.options).map(function (o) { return o.value; }).join(",") === ",bearer,x-api-key,auto",
     "a stored value outside the option list is shown as its own option beside the valid ones: " + (staleSel && staleSel.value));

  // --- a secret is never sent to the page
  const secret = Array.from(panel.querySelectorAll(".cdbx-sections .cdbx-row"))
    .find(function (r) { return keyOf(r) === "inferenceGatewayApiKey"; });
  ok(!!secret, "the secret row is rendered");
  const box = secret.querySelector("input");
  ok(box.type === "password", "as a password field");
  ok(box.value === "", "with no value in the DOM");
  ok(box.placeholder.indexOf("stored") >= 0, "but it says one is stored: " + box.placeholder);
  ok(panel.textContent.indexOf("sk-secret") < 0, "the secret itself never reaches the page");

  // --- object model entries show as JSON lines, never "[object Object]"
  const models = Array.from(panel.querySelectorAll(".cdbx-sections .cdbx-row"))
    .find(function (r) { return keyOf(r) === "inferenceModels"; });
  const area = models && models.querySelector("textarea");
  ok(!!area, "the model list row is a textarea");
  ok(area.value.indexOf("[object Object]") < 0, "an object entry is not stringified to [object Object]: " + JSON.stringify(area.value));
  ok(area.value === 'claude-opus-4-8\n{"name":"claude-sonnet-4-6","labelOverride":"Sonnet"}',
     "strings stay bare, objects become one JSON line each: " + JSON.stringify(area.value));

  // --- a locked key cannot be written from here
  const locked = Array.from(panel.querySelectorAll(".cdbx-sections .cdbx-row"))
    .find(function (r) { return keyOf(r) === "disableDeploymentModeChooser"; });
  ok(!!locked, "the key that would lock the machine into 3P is shown");
  ok(locked.querySelector(".cdbx-switch").disabled,
     "but its switch is disabled, so this page can never write it");
  ok(locked.textContent.indexOf("read-only") >= 0, "and the row says why");

  // --- the dropdown popup: Chromium paints it from the SELECT's own colors, and
  //     a popup is not composited over the page, so a translucent background
  //     leaves it unreadable (white on white in the dark modal).
  const sel = panel.querySelector(".cdbx-select");
  ok(!!sel, "a select is rendered");
  const selBg = getComputedStyle(sel).backgroundColor;
  ok(alphaOf(selBg) === 1,
     "the select's background is fully opaque, so its popup is too: " + selBg);
  const opt = sel.querySelector("option");
  const optBg = getComputedStyle(opt).backgroundColor;
  const optFg = getComputedStyle(opt).color;
  ok(alphaOf(optBg) === 1, "so is every option's: " + optBg);
  ok(optBg !== optFg, "and the option text is not the same colour as its background");
  const surface = panel.style.getPropertyValue("--cdbx-surface");
  ok(surface === "rgb(38,38,36)",
     "the modal's own opaque surface was measured, not the panel's own translucency: " + surface);
  ok(panel.style.getPropertyValue("--cdbx-ink") === "rgb(245, 244, 239)",
     "and the modal's ink with it");
  ok(panel.style.colorScheme === "dark" || panel.style.colorScheme === "light",
     "and color-scheme is set, so Chromium paints the popup chrome to match: " +
     panel.style.colorScheme);

  // --- the file paths are stated, and they open
  ok(panel.textContent.indexOf("configLibrary") >= 0, "the configuration file path is shown");
  ok(panel.textContent.indexOf("claude_desktop_config.json") >= 0, "so is the mode file");
  const rowsP = panel.querySelectorAll(".cdbx-pathrow");
  ok(rowsP.length === 3, "three file links: the config, the mode file and the managed policy (" +
     rowsP.length + ")");
  const link = rowsP[0].querySelector(".cdbx-pathlink");
  ok(link.tagName === "BUTTON" && link.textContent.indexOf("configLibrary") >= 0,
     "the path itself is the link");
  link.click();
  await sleep(40);
  ok(window.__revealCalls.indexOf("deploy-config:open") >= 0,
     "clicking it asks the main process to open that LOCATION, not a path: " +
     window.__revealCalls.join(","));
  rowsP[1].querySelector(".cdbx-pathbtn").click();
  await sleep(40);
  ok(window.__revealCalls.indexOf("deploy-mode:folder") >= 0,
     "and the folder button reveals it in the file manager");
  ok(Array.from(rowsP).map(function (r) {
       return r.querySelector(".cdbx-pathlink").textContent;
     }).every(function (t) { return t.indexOf("/") === 0; }),
     "every link shows an absolute path");

  // --- the Ollama line under "Gateway base URL" (issue #377)
  const gwRow = () => Array.from(document.querySelectorAll(".cdbx-panel .cdbx-sections .cdbx-row"))
    .find(function (r) { return keyOf(r) === "inferenceGatewayBaseUrl"; });
  const ollamaLine = () => { const r = gwRow(); return r ? r.querySelector(".cdbx-deploy-ollama") : null; };
  const lineText = (l) => l && l.firstChild ? l.firstChild.nodeValue : "";
  const reopen = async () => { deployItem.click(); await sleep(140); };
  ok((window.__deployOllamaCalls || []).length >= 1 && window.__deployOllamaCalls.every(function (n) { return n === 0; }),
     "the panel asked main for the Ollama line, passing no argument (no address): " + JSON.stringify(window.__deployOllamaCalls));
  ok(!!gwRow() && !ollamaLine(), "not Ollama (main answers null): nothing is rendered under the row");
  const HEAD = "Ollama 0.40.22 answers at this address.";
  const TOO_SMALL = " A context below 32,000 tokens is too small for this app: a Chat request is about 15,000 tokens with Desktop home \"no-vm\" and about 32,000 with the default home, " +
    "a Code session about 30,000. Ollama refuses longer prompts (\"the prompt is longer than the context length\") or cuts them, and the answers stop " +
    "making sense. Raise the context in Ollama: start it with OLLAMA_CONTEXT_LENGTH=64000, or use a model copy made with \"PARAMETER num_ctx\" and put " +
    "its name in the Model list (Ollama recipe, step 2).";
  const dv = [
    [{ version: "0.40.22", models: [] }, HEAD + " No model is loaded right now: send a first message, then use \"check again\" to see the context it runs with.", false,
      "Ollama, nothing loaded"],
    [{ version: "0.40.22", models: [{ name: "llama3.1-48k:latest", context: 49152, gpuPercent: 100 }] },
      HEAD + " Loaded now: llama3.1-48k with a context of 49,152 tokens.", false, "one model, enough context, :latest stripped"],
    [{ version: "0.40.22", models: [{ name: "llama3.1-48k:latest", context: 49152, gpuPercent: 100 }, { name: "qwen2.5:7b", context: 32768, gpuPercent: 80 }] },
      HEAD + " Loaded now: llama3.1-48k (49,152), qwen2.5:7b (32,768). 20% of qwen2.5:7b runs on the CPU, which slows every turn.", false,
      "several models: listed with their contexts, the CPU share names its model"],
    [{ version: "0.40.22", models: [{ name: "llama3.1:latest", context: 4096, gpuPercent: 60 }] },
      HEAD + " Loaded now: llama3.1 with a context of 4,096 tokens." + TOO_SMALL + " 40% of the model runs on the CPU, which slows every turn.", true,
      "a context below 32,000: the warning, plus the CPU share"],
    [{ version: "0.40.22", models: [{ name: "a:latest", context: 65536, gpuPercent: null }, { name: "b:9b", context: 8192, gpuPercent: null }] },
      HEAD + " Loaded now: a (65,536), b:9b (8,192)." + TOO_SMALL, true, "any one model below 32,000 makes it a warning"]
  ];
  for (const [o, want, warn, label] of dv) {
    window.__deployOllama = o;
    await reopen();
    const l = ollamaLine();
    ok(!!l && lineText(l) === want && l.classList.contains("cdbx-warn") === warn && l.classList.contains("cdbx-note"),
       label + ": " + lineText(l));
  }
  // "check again" re-asks and repaints; the filter box redraws rows without asking.
  const again = ollamaLine() && Array.from(ollamaLine().querySelectorAll("button.cdbx-clear")).find(function (b) { return b.textContent === "check again"; });
  ok(!!again, "the line carries a check-again button");
  const before = window.__deployOllamaCalls.length;
  window.__deployOllama = { version: "0.40.22", models: [] };
  again.click(); await sleep(60);
  ok(window.__deployOllamaCalls.length === before + 1 && /No model is loaded/.test(lineText(ollamaLine())), "check again asks once more and repaints the line");
  const filt = document.querySelector(".cdbx-panel .cdbx-search");
  filt.value = "Gateway"; filt.dispatchEvent(new Event("input", { bubbles: true })); await sleep(30);
  ok(window.__deployOllamaCalls.length === before + 1 && !!ollamaLine(), "filtering redraws the row from the kept answer, without asking again");
  filt.value = ""; filt.dispatchEvent(new Event("input", { bubbles: true })); await sleep(30);
  window.__deployOllama = null;
  const again2 = Array.from(ollamaLine().querySelectorAll("button.cdbx-clear")).find(function (b) { return b.textContent === "check again"; });
  ok(!!again2 && !again2.disabled, "the repainted line has a fresh, enabled check-again button");
  again2.click(); await sleep(60);
  ok(!ollamaLine(), "Ollama gone on check again: the line disappears");
  // A saved new address: the old answer is gone at once, not left under the
  // new address while main is asked (the answer is held back here).
  window.__deployOllama = { version: "0.40.22", models: [{ name: "llama3.1:latest", context: 4096, gpuPercent: 100 }] };
  await reopen();
  ok(!!ollamaLine(), "an Ollama line is painted before the save");
  const realOllama = window.cdbExtra.deployOllama;
  let release = null;
  window.cdbExtra.deployOllama = function () {
    window.__deployOllamaCalls.push(arguments.length);
    return new Promise(function (res) { release = function () { res({ ok: true, ollama: { version: "0.40.22", models: [] } }); }; });
  };
  const gwInput = gwRow().querySelector("input.cdbx-input");
  gwInput.value = "http://127.0.0.1:11435";
  gwInput.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  await sleep(60);
  ok(window.__deployCalls.indexOf('set:inferenceGatewayBaseUrl="http://127.0.0.1:11435"') >= 0 && !!release && !ollamaLine(),
     "saving the base URL clears the old line before the new answer arrives");
  if (release) release();
  await sleep(40);
  ok(!!ollamaLine() && /No model is loaded/.test(lineText(ollamaLine())), "and the new answer is painted when it arrives");
  window.cdbExtra.deployOllama = realOllama;
  window.__deployState.local.values.inferenceGatewayBaseUrl = "http://127.0.0.1:4000";
  window.__deployOllama = null;
  // Another provider: main is not asked at all.
  const vals = window.__deployState.local.values;
  const prov = vals.inferenceProvider;
  vals.inferenceProvider = "vertex";
  const n0 = window.__deployOllamaCalls.length;
  window.__deployOllama = { version: "0.40.22", models: [] };
  await reopen();
  ok(window.__deployOllamaCalls.length === n0 && !document.querySelector(".cdbx-panel .cdbx-deploy-ollama"), "a provider other than gateway: no call, no line");
  vals.inferenceProvider = prov;
  window.__deployOllama = null;
}

async function themesPanel(themesItem) {
  themesItem.click();
  await sleep(80);
  ok(!!document.querySelector(".cdbx-sections"), "the Themes panel renders sections");
  ok(Array.from(document.querySelectorAll('.cdbx-sec-h .cdbx-sec-t')).filter(e => e.textContent === 'Message input appearance').length === 1,
     "both appearance controls share one Message input appearance heading");
  const compact = document.querySelector('.cdbx-switch[aria-label="Frost only the input field"]');
  ok(!!compact && !compact.disabled, "compact frost switch is available in Themes");
  if (compact) {
    const initial=compact.getAttribute("aria-checked"); compact.click(); await sleep(20);
    ok(compact.getAttribute("aria-checked")!==initial, "compact frost toggles live");
    compact.click(); await sleep(20);
    ok(compact.getAttribute("aria-checked")===initial, "outer frost can be restored");
  }
  const reply = document.querySelector('.cdbx-switch[aria-label="Frosted message input"]');
  ok(!!reply && !reply.disabled, "reply surroundings switch is available in Themes");
  if (reply) {
    const initial=reply.getAttribute("aria-checked");
    reply.click(); await sleep(20);
    ok(reply.getAttribute("aria-checked")!==initial, "reply surroundings can be toggled live");
    reply.click(); await sleep(20);
    ok(reply.getAttribute("aria-checked")===initial, "reply surroundings can be restored");
  }
  {
    const origComposerRead = window.cdbExtra.transparentChatComposerRead;
    const origFieldRead = window.cdbExtra.frostedReplyFieldRead;
    window.cdbExtra.transparentChatComposerRead = function () {
      return Promise.resolve({ ok: false, error: "message input appearance is Linux only" });
    };
    window.cdbExtra.frostedReplyFieldRead = function () {
      return Promise.resolve({ ok: false, error: "message input appearance is Linux only" });
    };
    document.getElementById("row-account").click();
    await sleep(30);
    themesItem.click();
    await sleep(80);
    ok(!document.querySelector('.cdbx-switch[aria-label="Frosted message input"]') &&
       !document.querySelector('.cdbx-switch[aria-label="Frost only the input field"]') &&
       Array.from(document.querySelectorAll('.cdbx-sec-h .cdbx-sec-t')).every(e => e.textContent !== 'Message input appearance'),
       "win32 ('Linux only'): message input appearance rows and heading are hidden");
    window.cdbExtra.transparentChatComposerRead = origComposerRead;
    window.cdbExtra.frostedReplyFieldRead = origFieldRead;
    document.getElementById("row-account").click();
    await sleep(30);
    themesItem.click();
    await sleep(80);
  }

  ok(!document.querySelector('.cdbx-panel .cdbx-switch[aria-label="open files with Ctrl+P from a quick-open box over the Files panel"]'),
     "the Files quick open switch is NOT in the Themes panel");

  headlineContract(document.querySelector(".cdbx-sections"), "Themes gallery");
  {
    const h = document.querySelector(".cdbx-sections .cdbx-sec-h");
    const before = document.querySelector(".cdbx-panel").innerHTML.replace(/ cdbx-sheen-play/g, "");
    h.querySelector(".cdbx-sec-t").dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
    ok(h.classList.contains("cdbx-sheen-play"), "a click on a headline label adds cdbx-sheen-play");
    ok(document.querySelector(".cdbx-panel").innerHTML.replace(/ cdbx-sheen-play/g, "") === before &&
       document.querySelectorAll(".cdbx-sheen-play").length === 1, "and changes nothing else");
    h.dispatchEvent(new window.Event("animationend"));
    ok(!h.classList.contains("cdbx-sheen-play"), "animationend removes it again");
  }
  const secs = sections();
  ok(labels() === "Your themes:1 | Linux:1 | Gaming:3 | Common:5 | More:1",
     "section order and counts: " + labels());
  ok(secs.length === 5, "five sections for this list (" + secs.length + ")");

  const linuxSec = secs[1];
  const gaming = secs[2];
  const commonSec = secs[3];
  const moreSec = secs[4];
  ok(linuxSec.cards.join(",") === "Cachyos", "Linux category sits right after Your themes");
  ok(gaming.cards.indexOf("Mario") >= 0, "the built-in mario is under Gaming, not lost in Common");
  ok(gaming.cards.indexOf("Zelda") >= 0, "a community gaming palette is under Gaming");
  ok(gaming.cards.indexOf("My-neon") >= 0, "a user gaming theme is under Gaming");
  ok(gaming.cards.join(",") === "Mario,My-neon,Zelda", "Gaming is alphabetical: " + gaming.cards.join(","));
  ok(secs[0].cards.join(",") === "My-own", "Your themes holds the non-gaming custom theme only");
  // Built-in and community share one section: the packaging tier is not
  // something a user picks a theme by.
  ok(commonSec.cards.join(",") === "Almond,Catppuccin-mocha,Dracula,Nord,Solarized",
     "Common merges built-in and community, alphabetically, and keeps the entry with no category field: " +
     commonSec.cards.join(","));
  ok(moreSec.cards.join(",") === "Mystery", "an unknown source tier is still shown, under More");
  ok(secs.reduce(function (n, s) { return n + s.cards.length; }, 0) === 11,
     "every theme appears exactly once across the sections");

  // The active card keeps its highlight and its badge wherever it is sectioned.
  const marioCard = Array.from(document.querySelectorAll(".cdbx-card")).find(function (c) {
    return c.querySelector(".cdbx-cardname").textContent === "Mario";
  });
  ok(marioCard.classList.contains("cdbx-on"), "the active theme card is still highlighted");
  ok(marioCard.querySelector(".cdbx-badge").textContent.indexOf("active") >= 0,
     "the active badge is unchanged");

  // Filtering searches across sections and takes empty headings with it.
  await type("nord");
  ok(labels() === "Common:1", "filtering to one theme leaves one section: " + labels());
  await type("linux");
  ok(labels() === "Linux:1", "the filter also matches the linux category: " + labels());
  await type("gaming");
  ok(labels() === "Gaming:3", "the filter also matches the gaming category: " + labels());
  await type("zzzz");
  ok(labels() === "", "no section heading survives a filter that matches nothing");
  ok(!!document.querySelector(".cdbx-panel .cdbx-empty"), "the empty message is shown instead");
  await type("");
  ok(labels() === "Your themes:1 | Linux:1 | Gaming:3 | Common:5 | More:1",
     "clearing the filter brings every section back");

  // The config file we write is a link, not just text - and it must be the file
  // a click here ACTUALLY writes, which depends on what exists on disk. This
  // fixture reports the .json as the effective target, so a hardcoded .jsonc
  // link would be wrong.
  let savedRow = document.querySelector(".cdbx-panel .cdbx-pathrow");
  ok(!!savedRow, "the Themes panel shows the config file it saves to");
  ok(savedRow.querySelector(".cdbx-pathlink").textContent.endsWith("claude-desktop-extra.json"),
     "naming the effective save target, not the registry's fixed .jsonc: " +
     savedRow.querySelector(".cdbx-pathlink").textContent);
  savedRow.querySelector(".cdbx-pathlink").click();
  await sleep(40);
  ok(window.__revealCalls.indexOf("config-json:open") >= 0,
     "and the link opens THAT file, derived from the path rather than hardcoded: " +
     window.__revealCalls.join(","));

  // Applying still works from inside a section.
  const zeldaCard = Array.from(document.querySelectorAll(".cdbx-card")).find(function (c) {
    return c.querySelector(".cdbx-cardname").textContent === "Zelda";
  });
  zeldaCard.click();
  await sleep(60);
  const nowActive = Array.from(document.querySelectorAll(".cdbx-card.cdbx-on"))
    .map(function (c) { return c.querySelector(".cdbx-cardname").textContent; });
  ok(nowActive.join(",") === "Zelda", "applying from a section moves the highlight: " + nowActive.join(","));
  savedRow = document.querySelector(".cdbx-panel .cdbx-pathrow");
  ok(savedRow.querySelector(".cdbx-pathlink").textContent.endsWith(".jsonc"),
     "an apply that reports a different file corrects the row: " +
     savedRow.querySelector(".cdbx-pathlink").textContent);
  savedRow.querySelector(".cdbx-pathlink").click();
  await sleep(40);
  ok(window.__revealCalls.indexOf("config-jsonc:open") >= 0,
     "and the link follows it too: " + window.__revealCalls.join(","));
  ok(labels() === "Your themes:1 | Linux:1 | Gaming:3 | Common:5 | More:1",
     "the sections survive a re-render after apply");

  // The overlay row: what themeOverlay merges over the picked theme, above the
  // filter, with a way to turn it off - and a way to pick one when it is off.
  function overlayRow() { return document.querySelector(".cdbx-panel .cdbx-overlay-row"); }
  function activeBadge() {
    var on = document.querySelector(".cdbx-panel .cdbx-card.cdbx-on");
    return on ? on.querySelector(".cdbx-badge").textContent : "";
  }
  let row = overlayRow();
  ok(!!row, "the Themes panel renders the overlay row");
  if (row) {
    ok(row.querySelector(".cdbx-id").textContent === "Overlay: Wallpaper accent",
       "it names the active overlay by display name, resolved from the candidates (the grid never lists a hidden theme): " +
       row.querySelector(".cdbx-id").textContent);
    ok(/over every theme you pick/.test(row.querySelector(".cdbx-note").textContent), "it says what the overlay does");
    const off = row.querySelector(".cdbx-row-aside .cdbx-btn");
    ok(!!off && off.textContent === "Turn off", "it offers Turn off");
    ok(!row.querySelector("select"), "no select while an overlay is active");
    const search = document.querySelector(".cdbx-panel .cdbx-search");
    ok(!!search && row.closest(".cdbx-list").compareDocumentPosition(search) & Node.DOCUMENT_POSITION_FOLLOWING,
       "the row sits above the filter box");
    ok(/active \+ overlay/.test(activeBadge()), "the active card's badge says an overlay is merged over it: " + activeBadge());

    off.click();
    await sleep(80);
    ok(window.__overlayCalls.join(",") === "", 'Turn off called setOverlay(""): ' + JSON.stringify(window.__overlayCalls));
    row = overlayRow();
    ok(!!row, "the row stays because there are candidates");
    const select = row && row.querySelector("select.cdbx-select");
    ok(!!select, "and now carries a select");
    const opts = select ? Array.from(select.options).map(function (o) { return o.value + "=" + o.textContent; }).join("|") : "";
    ok(opts === "=none|wallpaper-accent=Wallpaper accent|my-own=My-own|my-neon=My-neon",
       "listing none first, then the candidates in engine order: " + opts);
    const apply = row && row.querySelector(".cdbx-row-aside .cdbx-btn");
    ok(!!apply && apply.textContent === "Apply", "and an Apply button");
    ok(apply.disabled, "Apply is disabled while none is selected");
    ok(!/overlay/.test(activeBadge()), "the badge dropped the overlay note: " + activeBadge());

    select.value = "my-own";
    select.dispatchEvent(new Event("change", { bubbles: true }));
    ok(!apply.disabled, "choosing a candidate enables Apply");
    apply.click();
    await sleep(80);
    ok(window.__overlayCalls.join(",") === ",my-own", "Apply called setOverlay with the chosen name: " + JSON.stringify(window.__overlayCalls));
    row = overlayRow();
    ok(!!row && row.querySelector(".cdbx-id").textContent === "Overlay: My-own",
       "the row names the new overlay: " + (row ? row.querySelector(".cdbx-id").textContent : "no row"));
    ok(/active \+ overlay/.test(activeBadge()), "and the badge is back: " + activeBadge());
    ok(labels() === "Your themes:1 | Linux:1 | Gaming:3 | Common:5 | More:1",
       "the sections survive the overlay re-render");
  }
}

// The invariant the broken injection violated: a <ul> may only ever hold <li>
// children. Whatever we insert, and wherever we insert it, that has to hold.
function assertMarkupIsValid() {
  const strays = [];
  Array.from(document.querySelectorAll("ul,ol")).forEach(function (list) {
    Array.from(list.children).forEach(function (kid) {
      if (kid.tagName !== "LI") strays.push(list.className + " > " + kid.tagName + "." + kid.className);
    });
  });
  ok(!strays.length, "every child of every list is an <li>: " + (strays.join("; ") || "none"));
  ok(!document.querySelector("ul > div, ul > span, ol > div, ol > span"),
     "no <div> or <span> is a child of a list");
}

// A cloned row: upstream classes on both halves, our glyph INSIDE the icon-font
// box, our label ONLY in the label span, and both rendering exactly like the
// sibling row it was cloned from.
function assertClonedRow(item, label, sibling) {
  const control = controlOf(item);
  const sibControl = sibling.querySelector("button,a") || sibling;
  ok(!!control, "the row has a control (" + label + ")");
  ok(control.tagName === sibControl.tagName, "the control keeps the row tag (" + control.tagName + ")");
  ok(sameClasses(control, sibControl, ["cdbx-item-btn", "cdbx-item", "cdbx-sel-fb"]),
     "the control carries exactly the sibling row's classes");
  ok(!control.id, "the cloned id was stripped");
  ok(!item.hasAttribute("data-testid") && !control.hasAttribute("data-testid"),
     "the cloned test id was stripped");
  ok(!control.hasAttribute("aria-current"), "no cloned selection attribute");
  ok(!control.hasAttribute("href"), "no cloned href");

  // --- icon
  const boxes = control.querySelectorAll(ICON_SEL);
  const box = boxes[0];
  const sibBox = sibControl.querySelector(ICON_SEL);
  if (sibBox) {
    ok(boxes.length === 1, "exactly one icon box survives (" + boxes.length + ")");
    ok(!!box, "the upstream icon-font box was kept, not replaced");
    ok(sameClasses(box, sibBox), "the icon box keeps the sibling icon's classes");
    ok(box.getAttribute("style") === sibBox.getAttribute("style"),
       "the icon box keeps the sibling icon's inline metrics");
    const svg = box.querySelector("svg");
    ok(!!svg, "our <svg> sits INSIDE the icon-font box");
    if (svg) {
      ok(svg.namespaceURI === SVGNS, "the glyph is in the SVG namespace");
      ok(svg.getAttribute("viewBox") === "0 0 24 24", "the glyph uses our 24x24 box");
      ok(svg.getAttribute("width") === "1em" && svg.getAttribute("height") === "1em",
         "the glyph is 1em square, so the icon font's size drives it");
      ok(svg.children.length >= 2, "the glyph has our own shapes (" + svg.children.length + ")");
      ok(Array.from(svg.children).every(function (s) { return s.namespaceURI === SVGNS; }),
         "our shapes are in the SVG namespace");
      ok(!!svg.querySelector('[fill="currentColor"], [stroke="currentColor"]'),
         "our shapes paint themselves with currentColor");
      const rect = svg.getBoundingClientRect();
      ok(Math.abs(rect.width - 20) <= 1 && Math.abs(rect.height - 20) <= 1,
         "the glyph renders at the icon font's 20px (" + rect.width + "x" + rect.height + ")");
    }
    ok(!/[\uE000-\uF8FF]/.test(box.textContent),
       "the upstream private-use ligature character is gone");
    ok(box.textContent.trim() === "", "the icon box carries no text at all");
  }

  // --- label
  const spans = labelSpans(control);
  if (sibBox) {
    ok(spans.length === 1, "the row has exactly one non-icon element, the label span (" + spans.length + ")");
  }
  const slot = spans[spans.length - 1] || control;
  ok(slot.textContent === label, "the label text is in the label span: " + JSON.stringify(slot.textContent));
  ok(control.textContent.trim() === label,
     "and nowhere else in the row: " + JSON.stringify(control.textContent.trim()));
  if (sibBox) {
    ok(box.compareDocumentPosition(slot) & Node.DOCUMENT_POSITION_FOLLOWING,
       "the label still follows the icon");
    const sibLabel = labelSpans(sibControl).pop();
    const fs = getComputedStyle(slot).fontSize;
    const sfs = getComputedStyle(sibLabel).fontSize;
    ok(fs === sfs, "the label renders at the sibling label's font-size (" + fs + " vs " + sfs + ")");
    ok(fs !== getComputedStyle(box).fontSize,
       "the label is NOT rendered at the icon font's size (" + fs + ")");
  }

  // --- geometry
  const mine = control.getBoundingClientRect();
  const theirs = sibControl.getBoundingClientRect();
  ok(Math.abs(mine.height - theirs.height) <= 1,
     "the row renders at the sibling's height (" + mine.height + " vs " + theirs.height + ")");
  ok(Math.abs(mine.left - theirs.left) <= 1,
     "the row is indented like the sibling (" + mine.left + " vs " + theirs.left + ")");
  ok(Math.abs(mine.width - theirs.width) <= 1,
     "the row is as wide as the sibling (" + mine.width + " vs " + theirs.width + ")");
}

async function assertPanelMounts(item) {
  const body = document.getElementById("panebody");
  item.click();
  await sleep(40);
  const panel = document.querySelector(".cdbx-panel");
  ok(!!panel, "our panel is mounted");
  if (!panel) return;
  ok(body.style.display === "none", "the pane's scrolling body is hidden, not removed");
  ok(document.getElementById("pane").style.display !== "none",
     "the content pane itself stays visible, so the close button survives");
  ok(!!document.getElementById("close-btn").offsetParent, "the close button is still rendered");
  const top = document.getElementById("toprow");
  if (top) ok(top.style.display !== "none", "the dialog's header row is not taken over");
  ok(panel.parentElement === body.parentElement,
     "our panel is a sibling of the pane's scrolling body");
  ok(document.getElementById("pane").contains(panel),
     "and it sits inside the content pane, on the pane's own background");
  const box = panel.getBoundingClientRect();
  ok(box.height > 100 && box.height <= 600,
     "our panel fits inside the dialog instead of stretching it (" + box.height + ")");
}

async function run() {
  // "<kind>-nested" / "<kind>-grid" is the same scenario on the nested or grid
  // pane shape (see dialog()).
  const nested = /-(nested|grid|deepgrid)$/.test(window.__fixture);
  const kind = window.__fixture.replace(/-(nested|grid|deepgrid)$/, "");
  const real = kind.indexOf("real") === 0;
  const items = ourItems();
  const box = navbox();

  // --- the Windows build: the page runs with navigator.platform "Win32" and
  //     offers the Models panel only.
  if (kind === "windows") {
    ok(items.length === 1, "Windows: one row was added (" + items.length + ")");
    ok(items.length === 1 && items[0].textContent.trim() === "Models",
       "Windows: the row is Models (" + (items[0] ? items[0].textContent.trim() : "none") + ")");
    window.__cmConfig = { ok: true, enabled: true, configured: true, lockedByJsonc: false, source: "default",
      surfaces: ["ccd", "code"], models: 1, webSearch: "", webSearchLocked: false,
      smallFastModel: "", smallFastModelLocked: false, searchConflict: "", subagentModel: "", subagentModelLocked: false,
      announce: true, announceLocked: false, announceText: "", preferRemoteControl: true, preferRemoteControlLocked: true, anthropicModels: [],
      presets: [
        { id: "deepseek", label: "DeepSeek", baseUrl: "https://api.deepseek.com/anthropic", keyHint: "sk-..." },
        { id: "opencode-go", label: "OpenCode Go", baseUrl: "https://opencode.ai/inference/go/anthropic",
          modelsUrl: "https://opencode.ai/inference/go/v1/models", sessionHeader: "x-opencode-session",
          userAgent: "claude-desktop-extra/1.0", stripBillingHeader: true }
      ],
      paths: { json: "C:\\Users\\u\\AppData\\Roaming\\Claude\\claude-desktop-extra.json" },
      providers: [{ id: "ocgo", baseUrl: "https://opencode.ai/inference/go/anthropic", locked: false, keyOk: true,
        keySource: "stored", preset: "opencode-go", sessionHeader: "x-opencode-session", effort: ["low", "max"], context: "1m",
        models: [{ id: "glm-5.3", alias: "claude-glm-5.3", listedAs: ["claude-glm-5.3[1m]"], name: "GLM-5.3",
          description: "", vision: false, thinking: true, context: "1m", effort: ["low", "max"], effortDefault: "max", badge: "", agent: false }] }] };
    if (items.length === 1) {
      await assertPanelMounts(items[0]);
      const winPanel = document.querySelector(".cdbx-panel");
      const winCard = winPanel && winPanel.querySelector(".cdbx-models-card");
      ok(!!winCard && /session header x-opencode-session/.test(winCard.querySelector(".cdbx-state").textContent),
         "Windows: Models panel renders provider cards and session header state");
      const rcWin = winPanel && winPanel.querySelector("button.cdbx-models-prefer-rc-box[role=switch]");
      ok(!!rcWin && rcWin.getAttribute("aria-checked") === "true" && rcWin.disabled && /claude-desktop-extra\.jsonc/.test(rcWin.title),
         "Windows: a locked, on Prefer Remote Control switch is disabled and says where it is set");
      const addBtn = winPanel && winPanel.querySelector(".cdbx-models-add-provider");
      if (addBtn) {
        addBtn.click();
        await sleep(30);
        const fWin = winPanel.querySelector(".cdbx-models-form-provider-new");
        const selWin = fWin && fWin.querySelector("select");
        if (selWin) {
          selWin.value = "opencode-go";
          selWin.dispatchEvent(new Event("change", { bubbles: true }));
        }
        const fWinInputs = fWin ? fWin.querySelectorAll("input.cdbx-input") : [];
        ok(fWinInputs.length === 6 && fWinInputs[4].value === "claude-desktop-extra/1.0" && fWinInputs[5].value === "x-opencode-session",
           "Windows: opencode-go preset prefills User-Agent and Session header in Add a provider");
      }
      // Windows search: Linux-only items stay absent; Models still matches.
      {
        const sIn = document.querySelector('input[data-settings-search]');
        const pop = document.createElement("div");
        pop.id = "win-search-pop";
        const stP = document.createElement("p");
        stP.setAttribute("role", "status");
        stP.className = "sr-only";
        const lb = document.createElement("div");
        lb.id = "win-search-lb";
        lb.setAttribute("tabindex", "-1");
        const emptyEl = document.createElement("div");
        emptyEl.className = "up-empty";
        emptyEl.textContent = "No matching settings";
        lb.appendChild(emptyEl);
        pop.appendChild(stP);
        pop.appendChild(lb);
        document.body.appendChild(pop);

        sIn.value = "jira";
        sIn.dispatchEvent(new Event("input", { bubbles: true }));
        await sleep(50);
        ok(!lb.querySelector(".cdbx-sr-wrap"), "Windows search: Linux-only setting (jira) produces no Extra results");
        ok(emptyEl.style.display !== "none", "Windows search: upstream empty state stays visible when no Extra match");

        sIn.value = "deepseek";
        sIn.dispatchEvent(new Event("input", { bubbles: true }));
        await sleep(50);
        ok(!!lb.querySelector(".cdbx-sr-wrap"), "Windows search: Models keyword (deepseek) produces Extra results");
        ok(emptyEl.style.display === "none", "Windows search: upstream empty state hides when Extra matches");
        sIn.value = "";
        sIn.dispatchEvent(new Event("input", { bubbles: true }));
        await sleep(30);
        pop.remove();
      }
    }
    return;
  }

  ok(items.length === LABELS.length, LABELS.length + " rows were added (" + items.length + ")");
  ok(!!document.querySelector(".cdbx-navgroup"), "the rainbow Extra label is in the DOM");
  ok(document.querySelector(".cdbx-navgroup").textContent === "Extra", "it says Extra");
  if (items.length !== LABELS.length) return;

  if (real) {
    // --- placement: header and list as SIBLINGS in the scroll container,
    //     immediately before the "Desktop app" header. No wrapper, no nesting.
    const hdr = document.querySelector(".cdbx-navhdr");
    const list = document.querySelector(".cdbx-navlist");
    ok(!!hdr, "our group header exists");
    ok(!!list, "our group list exists");
    if (!hdr || !list) return;
    const kids = Array.from(box.children);
    const desktopHdr = childByText("Desktop app");
    const desktopList = desktopHdr.nextElementSibling;
    ok(hdr.parentElement === box, "our header is a direct child of the scroll container");
    ok(list.parentElement === box, "our list is a direct child of the scroll container");
    ok(kids.indexOf(list) === kids.indexOf(hdr) + 1, "our header and list are adjacent siblings");
    ok(kids.indexOf(desktopHdr) === kids.indexOf(list) + 1,
       "the pair sits immediately before the Desktop app header");
    ok(!hdr.parentElement.closest("ul") && !list.parentElement.closest("ul"),
       "neither of them was nested inside an upstream <ul>");
    ok(!box.querySelector(".cdbx-navhdr .cdbx-item"), "our rows are not inside our header");
    assertMarkupIsValid();
    ok(box.querySelectorAll("ul").length === 4,
       "the three upstream lists are untouched and exactly one was added (" +
       box.querySelectorAll("ul").length + ")");
    ok(Array.from(box.children).filter(function (n) { return n.textContent.trim() === "Settings"; }).length === 1,
       "no upstream group header was duplicated");

    // --- the frame is a clone of the real one.
    ok(hdr.tagName === desktopHdr.tagName, "our header keeps the upstream header tag");
    ok(sameClasses(hdr, desktopHdr, ["cdbx-group", "cdbx-navhdr"]),
       "our header keeps the upstream header classes (" + hdr.className + ")");
    ok(hdr.textContent.trim() === "Extra", "our header says Extra");
    ok(hdr.firstElementChild && hdr.firstElementChild.classList.contains("cdbx-navgroup"),
       "the rainbow class is on the header text only");
    ok(!hdr.classList.contains("cdbx-navgroup-fb"), "the fabricated-header class is NOT used");
    ok(getComputedStyle(hdr).fontSize === getComputedStyle(desktopHdr).fontSize,
       "our header renders at the upstream header's font-size");
    ok(list.tagName === desktopList.tagName, "our list keeps the upstream list tag (" + list.tagName + ")");
    ok(sameClasses(list, desktopList, ["cdbx-group", "cdbx-navlist"]),
       "our list keeps the upstream list classes (" + list.className + ")");
    ok(list.children.length === LABELS.length, "our list holds exactly our own rows");
    ok(items.every(function (it) { return it.parentElement === list; }),
       "both rows are children of our cloned list");
    ok(items.every(function (it) { return it.tagName === "LI"; }),
       "our rows are <li> - valid children of a <ul>");
    ok(list.textContent.replace(/\s+/g, "") === LABELS.join("").replace(/\s+/g, ""),
       "no upstream text survived the clone: " + JSON.stringify(list.textContent.trim()));

    // --- the rows are clones of a real row of that same group.
    const sibling = document.getElementById("row-developer").parentElement;
    LABELS.forEach(function (label, i) { assertClonedRow(items[i], label, sibling); });

    // --- the shortened labels carry their full name as a tooltip, and only they
    //     do: a title repeating the label it sits on would be noise.
    LABELS.forEach(function (label, i) {
      const tip = controlOf(items[i]).getAttribute("title");
      if (TOOLTIPS[label]) {
        ok(tip === TOOLTIPS[label],
           "the " + label + " row's tooltip carries the full name: " + JSON.stringify(tip));
      } else {
        ok(tip === null, "the " + label + " row carries no tooltip: " + JSON.stringify(tip));
      }
    });

    // --- selection migration, both directions.
    const upstreamSel = document.getElementById("row-general");
    const before = upstreamSel.className;
    const attrMode = kind === "real";
    const ambiguous = kind === "real-ambiguous";
    await assertPanelMounts(items[0]);
    const ctl0 = controlOf(items[0]);
    if (ambiguous) {
      // Two rows deviate from the shared shape and none carries an attribute, so
      // which one is "selected" is not knowable: our own outline, and upstream is
      // left completely alone.
      ok(ctl0.classList.contains("cdbx-sel-fb"),
         "an ambiguous nav gets our own outline instead of a borrowed pill");
      ok(upstreamSel.className === before, "the upstream row is left untouched");
      ok(!ctl0.classList.contains("bg-alpha-2"), "no upstream selected class was taken");
      ok(diags.some(function (d) { return d.indexOf("no selected-row class diff") >= 0; }),
         "the missing class diff was reported through the diag channel");
      ok(diags.some(function (d) { return d.indexOf("cloned from") >= 0; }),
         "the group is still a clone - only the selected look falls back");
      document.getElementById("row-account").click();
      await sleep(30);
      ok(!ctl0.classList.contains("cdbx-sel-fb"), "the outline is removed on leaving");
      ok(!document.querySelector(".cdbx-panel"), "the panel unmounts");
      return;
    }
    if (attrMode) {
      ok(ctl0.getAttribute("aria-current") === "page", "our button took over aria-current");
      ok(!upstreamSel.hasAttribute("aria-current"), "the upstream button gave up aria-current");
    } else {
      ok(!ctl0.hasAttribute("aria-current"), "no aria-current is invented when upstream uses none");
    }
    ok(ctl0.classList.contains("bg-alpha-2") && ctl0.classList.contains("font-medium") &&
       ctl0.classList.contains("text-primary"), "our button took over the selected classes");
    ok(!ctl0.classList.contains("text-secondary"), "our button dropped the unselected colour class");
    ok(!upstreamSel.classList.contains("bg-alpha-2"), "the upstream button gave the selected classes up");
    ok(upstreamSel.classList.contains("text-secondary"), "the upstream button got the base colour back");
    ok(!ctl0.classList.contains("cdbx-sel-fb"), "no fallback outline when a real diff exists");
    ok(document.getElementById("row-org").classList.contains("orglink"),
       "the list-less organization link was not mistaken for a nav row");

    controlOf(items[1]).parentElement.click();
    await sleep(30);
    ok(!ctl0.classList.contains("bg-alpha-2") && !ctl0.hasAttribute("aria-current"),
       "switching between our rows moves the selected look along");
    ok(controlOf(items[1]).classList.contains("bg-alpha-2"), "and the other row takes it");

    document.getElementById("row-account").click();
    await sleep(30);
    ok(upstreamSel.className === before, "the upstream selected row is exactly restored");
    if (attrMode) ok(upstreamSel.getAttribute("aria-current") === "page", "aria-current came back");
    ok(!controlOf(items[1]).classList.contains("bg-alpha-2") &&
       !controlOf(items[1]).hasAttribute("aria-current"), "our row gave the selected look back");
    ok(!document.querySelector(".cdbx-panel"), "our panel is unmounted");
    ok(document.getElementById("panebody").style.display !== "none",
       "the pane's scrolling body is visible again");

    // Clicking a row of ANOTHER group also restores (the listener sits on the
    // scroll container, the level our header and list live at).
    items[0].click();
    await sleep(30);
    document.getElementById("row-extensions").click();
    await sleep(30);
    ok(!document.querySelector(".cdbx-panel"), "a click in another group restores too");

    // Keyboard: a cloned <button> activates by itself, so no key handler of ours
    // may fire on top of the synthetic click.
    ok(diags.some(function (d) { return d.indexOf("nav shape") >= 0; }),
       "a DOM-shape diagnostic was logged");
    const shape = diags.find(function (d) { return d.indexOf("nav shape") >= 0; }) || "";
    ok(shape.indexOf("Cowork") < 0 && shape.indexOf("text-secondary") < 0 && shape.indexOf("truncate") < 0,
       "the shape diagnostic leaks no class names and no page text");
    ok(shape.indexOf("icon=box") >= 0, "the shape diagnostic records the icon-font box");
    ok(shape.indexOf("hdr[desktop app]") >= 0, "and which group header it anchored on");
    ok(shape.indexOf("via=testid") >= 0,
       "and that the nav itself was found language-independently: " + shape);
    ok(shape.length <= 300, "the shape diagnostic fits the diag channel (" + shape.length + ")");
    ok(diags.some(function (d) { return d.indexOf("cloned from") >= 0; }),
       "the install line reports the clone path");
    ok(!diags.some(function (d) { return d.indexOf("carries no") >= 0; }),
       "no icon complaint for a nav that has icon boxes");

    if (kind === "real") {
      await themesPanel(items[0]);
      await featuresPanel(items[1]);
      await cubgPanel(items[3]);
      await cusPanel(items[2], items[3]);
      await escTwoPages(items[1], items[3]);
      await modelsPanel(items[4]);
      await shortcutsPanel(items[1], items[5]);
      await holdKeysSection(items[1], items[5]);
      await flagsPanel(items[6]);
      await drawnCursorRow(items[3], items[6]);
      await cuGlowRow(items[3]);
      await cuWlrRow(items[3]);
      window.__cuWlrState = undefined;
      // What the page sends for both directions, for the bridge pipeline below.
      await (async function () {
        const open = async function () { document.getElementById("row-account").click(); await sleep(20); items[3].click(); await sleep(150); return document.querySelector(".cdbx-panel"); };
        const cu = await open();
        const sw = cu.querySelector('.cdbx-switch[aria-label="use wlroots-bridge on other Wayland compositors"]');
        window.__cuWlrCalls = [];
        if (sw) { sw.click(); await sleep(60); sw.click(); await sleep(60); }
        window.__cuWlrPayloads = window.__cuWlrCalls;
      })();
      await codeSessionsRow(items[3], items[6]);
      await deployPanel(items[7]);
      await settingsSearchPanel(items);
      // Last: it re-mounts the nav, so the items above are stale afterwards.
      await deepLink();
    }
    return;
  }

  // --- the same nav in Spanish. Everything asserted here is placement and
  //     diagnostics: the panels are English-independent and are covered by the
  //     "real" scenario, so what these two pin is that a translated interface
  //     reaches the SAME rendering - a cloned header and list pair - and never
  //     the divider fallback.
  if (kind.indexOf("es-") === 0) {
    const byId = kind === "es-testid";
    const hdr = document.querySelector(".cdbx-navhdr");
    const list = document.querySelector(".cdbx-navlist");
    ok(!!hdr && !!list, "a cloned header and list pair was built for a Spanish nav");
    ok(!document.querySelector(".cdbx-navgroup-fb"),
       "the divider fallback did NOT run - the group is a real clone");
    if (!hdr || !list) return;
    const kids = Array.from(box.children);
    // Where the pair belongs: before the desktop group when the test ids are
    // there to point at it, and otherwise before the last group that has a list
    // of its own - never after the organization section, which has none.
    const anchorText = byId ? "Aplicación de escritorio" : "Personalizar";
    const anchorHdr = childByText(anchorText);
    ok(!!anchorHdr, "the anchor header is in the fixture: " + anchorText);
    ok(hdr.parentElement === box && list.parentElement === box,
       "both are direct children of the scroll container");
    ok(kids.indexOf(list) === kids.indexOf(hdr) + 1, "our header and list are adjacent siblings");
    ok(anchorHdr && kids.indexOf(anchorHdr) === kids.indexOf(list) + 1,
       "the pair sits immediately before the " + anchorText + " header");
    ok(hdr.textContent.trim() === "Extra", "our header says Extra");
    ok(list.children.length === LABELS.length, "our list holds exactly our own rows");
    ok(items.every(function (it) { return it.tagName === "LI" && it.parentElement === list; }),
       "our rows are <li> children of our cloned list");
    ok(sameClasses(hdr, anchorHdr, ["cdbx-group", "cdbx-navhdr"]),
       "our header carries the upstream header classes (" + hdr.className + ")");
    assertMarkupIsValid();
    ok(box.querySelectorAll("ul").length === 4,
       "the three upstream lists are untouched and exactly one was added (" +
       box.querySelectorAll("ul").length + ")");
    LABELS.forEach(function (label, i) {
      assertClonedRow(items[i], label, document.getElementById("row-skills").parentElement);
    });

    const shape = diags.find(function (d) { return d.indexOf("nav shape") >= 0; }) || "";
    ok(!!shape, "a DOM-shape diagnostic was logged");
    ok(shape.indexOf(byId ? "via=testid" : "via=labels") >= 0,
       "it names the path the nav was found by: " + shape);
    ok(shape.indexOf(byId ? "hdr[#structure]" : "hdr[#last-group]") >= 0,
       "and the tier the anchor came from rather than its text: " + shape);
    // The anchor's own text is the user's interface language. It is page content
    // and it must not reach the log, so the whole line is checked for it.
    const spanish = ["Ajustes", "Aplicaci", "Personalizar", "Habilidades", "Cuenta",
                     "Capacidades", "Desarrollador", "Organizaci"];
    const leaked = spanish.filter(function (w) {
      return diags.some(function (d) { return d.indexOf(w) >= 0; });
    });
    ok(!leaked.length, "no translated page text reached the diag channel: " + (leaked.join(",") || "none"));
    ok(!diags.some(function (d) { return d.indexOf("behind a divider") >= 0; }),
       "and the fallback rendering was never reported");
    ok(diags.some(function (d) {
      return d.indexOf(byId ? "cloned from the group found by structure, not by label"
                            : "cloned from the last group, found by structure") >= 0;
    }),
       "the install line names the anchor by tier, with no page text: " +
       (diags.find(function (d) { return d.indexOf("Extra nav group added") >= 0; }) || "-"));

    // Selection still migrates: aria-current is on a row of a group we did not
    // anchor on, which is the case the re-scan in selectOurs exists for.
    const upstreamSel = document.getElementById("row-general");
    const before = upstreamSel.className;
    await assertPanelMounts(items[0]);
    ok(controlOf(items[0]).getAttribute("aria-current") === "page",
       "our button took over aria-current");
    ok(!upstreamSel.hasAttribute("aria-current"), "the upstream button gave it up");
    ok(!controlOf(items[0]).classList.contains("cdbx-sel-fb"), "so no outline is needed");
    document.getElementById("row-account").click();
    await sleep(30);
    ok(upstreamSel.className === before, "the upstream selected row is exactly restored");
    ok(upstreamSel.getAttribute("aria-current") === "page", "aria-current came back");
    ok(!document.querySelector(".cdbx-panel"), "the panel unmounts");
    return;
  }

  if (kind === "no-headers") {
    // --- fallback into a real list: the divider must be a valid list child.
    const hdr = document.querySelector(".cdbx-navgroup-fb");
    ok(!!hdr, "the fabricated divider is in the DOM");
    if (!hdr) return;
    ok(hdr.tagName === "LI", "the divider is an <li>, a valid child of a <ul> (" + hdr.tagName + ")");
    ok(hdr.parentElement.tagName === "UL", "it was appended to a real list");
    ok(hdr.parentElement === box.querySelectorAll("ul")[1], "to the LAST list, after its own rows");
    ok(hdr.nextElementSibling === items[0], "the divider immediately precedes our rows");
    ok(items.every(function (it) { return it.tagName === "LI" && it.parentElement === hdr.parentElement; }),
       "our rows are list children next to it");
    ok(getComputedStyle(hdr).display === "block" && getComputedStyle(hdr).listStyleType === "none",
       "the divider carries no list marker");
    assertMarkupIsValid();
    ok(!document.querySelector(".cdbx-navhdr,.cdbx-navlist"), "no cloned frame was claimed");
    ok(diags.some(function (d) { return d.indexOf("behind a divider") >= 0; }),
       "the fallback was reported through the diag channel");
    ok(diags.some(function (d) { return d.indexOf("nor a group header shape") >= 0; }),
       "and it says that neither the label nor the structural anchor was found");

    const sibling = document.getElementById("row-developer").parentElement;
    LABELS.forEach(function (label, i) { assertClonedRow(items[i], label, sibling); });

    // The frame falls back but the selected look does not: aria-current is here.
    const upstreamSel = document.getElementById("row-general");
    const before = upstreamSel.className;
    await assertPanelMounts(items[0]);
    ok(controlOf(items[0]).getAttribute("aria-current") === "page",
       "the selected look still migrates in the fallback rendering");
    ok(!controlOf(items[0]).classList.contains("cdbx-sel-fb"), "so no outline is needed");
    document.getElementById("row-account").click();
    await sleep(30);
    ok(upstreamSel.className === before, "and it is given back exactly");
    ok(upstreamSel.getAttribute("aria-current") === "page", "aria-current came back");
    ok(!document.querySelector(".cdbx-panel"), "the panel unmounts");
    return;
  }

  // --- kind === "bare": every degradation at once.
  const hdr = document.querySelector(".cdbx-navgroup-fb");
  ok(!!hdr, "the fabricated header is in the DOM");
  if (!hdr) return;
  ok(hdr.tagName === "DIV", "with no list to append to it is a <div> in the nav container");
  ok(hdr.parentElement === box, "appended to the nav container itself");
  ok(hdr.querySelector(".cdbx-navgroup").textContent === "Extra", "the fallback header says Extra");
  assertMarkupIsValid();
  ok(items[0].tagName === "A" && items[0].classList.contains("nvi"),
     "the rows are still clones of the real row");
  ok(!items[0].hasAttribute("href"), "the cloned href was stripped");
  ok(items[0].getAttribute("role") === "button" && items[0].getAttribute("tabindex") === "0",
     "a link clone is made focusable and activatable by hand");
  ok(items[0].classList.contains("cdbx-item") && items[0].classList.contains("cdbx-item-btn"),
     "cell and control are the same element here");
  ok(LABELS.every(function (label, i) { return items[i].textContent.trim() === label; }),
     "the labels are appended as text when the row has no label element");
  ok(diags.some(function (d) { return d.indexOf("icon box") >= 0 && d.indexOf("<svg>") >= 0; }),
     "the missing icon box was reported through the diag channel");
  ok(diags.some(function (d) { return d.indexOf("behind a divider") >= 0; }),
     "so was the fallback rendering");

  await assertPanelMounts(items[0]);
  ok(items[0].classList.contains("cdbx-sel-fb"),
     "without a computable class diff our own outline marks the active row");
  document.querySelectorAll(".nvi")[1].click();
  await sleep(30);
  ok(!document.querySelector(".cdbx-panel"), "the fallback panel unmounts");
  ok(!items[0].classList.contains("cdbx-sel-fb"), "the fallback outline is removed again");

  // Keyboard activation, the only way in for a link clone with no href.
  items[1].dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  await sleep(40);
  ok(!!document.querySelector(".cdbx-panel"), "Enter on a link clone opens the panel");
}
`;

function html(fixture, name) {
  return `<!doctype html>
<html><head><meta charset="utf-8"><style>
  * { box-sizing: border-box; }
  body { margin: 0; font-family: system-ui, sans-serif; font-size: 16px; }
  button { border: 0; background: none; font: inherit; color: inherit; }
  ul { margin: 0; padding: 0; list-style: none; }
  /* dialog shell, mirroring the capture's own layout classes */
  .dialog { display: flex; width: 900px; height: 600px; background: #262624; color: #f5f4ef; }
  .navcol { display: flex; width: 192px; flex: 0 0 auto; flex-direction: column; gap: 8px; border-right: 1px solid #eee; }
  .navbox { display: flex; min-height: 0; flex: 1 1 auto; flex-direction: column; gap: 8px; overflow-y: auto; padding: 0 12px 12px; }
  .pane { display: flex; min-height: 0; min-width: 0; flex: 1 1 auto; flex-direction: column; }
  .panehead { display: flex; flex: 0 0 auto; height: 44px; align-items: center; padding: 0 12px; }
  .subhead { flex: 0 0 auto; height: 12px; }
  .contents { display: contents; }
  .dialog-grid { display: grid; grid-template-columns: auto minmax(0, 1fr); grid-template-rows: auto minmax(0, 1fr); }
  .grid-nav { grid-row-start: 2; min-height: 0; }
  .grid-top { grid-column: 1 / -1; grid-row-start: 1; display: flex; height: 48px; align-items: center; justify-content: space-between; padding: 0 12px; }
  .grid-pane { min-height: 0; }
  .wrapcol { position: relative; display: flex; min-height: 0; flex: 1 1 auto; flex-direction: column; }
  .panebody { position: relative; min-height: 0; flex: 1 1 auto; overflow-y: auto; overflow-x: hidden; padding: 8px 24px 20px; }
  .orglink { display: flex; height: 32px; align-items: center; gap: 8px; border-radius: 6px; padding: 0 8px; color: #555; }
  .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0,0,0,0); }
  .nvi { display: block; padding: 6px 8px; font-size: 14px; }
  /* the utility classes the captured rows actually use */
  .flex { display: flex; } .flex-col { flex-direction: column; } .items-center { align-items: center; }
  .w-full { width: 100%; } .min-w-0 { min-width: 0; } .flex-1 { flex: 1 1 0%; } .shrink-0 { flex-shrink: 0; }
  .truncate { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .gap-sm { gap: 8px; } .gap-px { gap: 1px; }
  .px-sm { padding-left: 8px; padding-right: 8px; } .px-md { padding-left: 12px; padding-right: 12px; }
  .pt-md { padding-top: 12px; } .pb-md { padding-bottom: 12px; }
  .h-control { height: 32px; } .rounded { border-radius: 6px; } .text-left { text-align: left; }
  .text-body { font-size: 14px; line-height: 20px; }
  .text-caption { font-size: 11px; line-height: 16px; }
  .bg-alpha-2 { background: rgba(0,0,0,0.06); } .font-medium { font-weight: 500; }
  .text-secondary { color: #555; } .text-primary { color: #111; } .text-muted { color: #888; }
  .opacity-60 { opacity: 0.6; }
${PAGE_CSS}
</style></head>
<body>
${fixture}
<pre id="cdb-results" hidden></pre>
<script>
window.__fixture = ${JSON.stringify(name)};
window.__scPageJs = ${JSON.stringify(SC_PAGE_JS).replace(/</g, "\\u003c")};
var results = [];
var diags = [];
function ok(cond, what) { results.push((cond ? "PASS " : "FAIL ") + what); }
function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
// The control of a form row by its label, or null when the form has no such row.
function fieldControl(form, label) {
  var row = Array.from(form.querySelectorAll(".cdbx-models-field")).find(function (r) {
    var l = r.querySelector(".cdbx-id");
    return l && l.textContent === label;
  });
  return row ? row.querySelector(".cdbx-row-aside input") : null;
}
function sameClasses(a, b, ignore) {
  var skip = ignore || [];
  var norm = function (n) {
    return Array.prototype.slice.call(n.classList).filter(function (c) {
      return skip.indexOf(c) < 0;
    }).sort().join(" ");
  };
  return norm(a) === norm(b);
}
function stub(value) { return function () { return Promise.resolve(value); }; }
// A theme list shaped like the real projection: two of the entries carry
// category "gaming" (one of them a community palette, one a user theme), one
// has no category field at all - the pre-category registry case.
function theme(name, source, category) {
  var e = { name: name, displayName: name.charAt(0).toUpperCase() + name.slice(1),
            source: source, light: ["#111", "#eee"], dark: ["#eee", "#111"] };
  if (category !== undefined) e.category = category;
  return e;
}
window.__themes = [
  theme("nord", "builtin", ""),
  theme("catppuccin-mocha", "builtin", ""),
  theme("cachyos", "builtin", "linux"),
  theme("mario", "builtin", "gaming"),
  theme("zelda", "community", "gaming"),
  theme("my-neon", "custom", "gaming"),
  theme("solarized", "community", ""),
  theme("dracula", "community"),
  theme("my-own", "custom", ""),
  theme("almond", "community", ""),
  theme("mystery", "weird-tier", "")
];
// The deployment fixture: running 1P, a stored gateway configuration with a
// secret, and the catalog subset the panel renders from. Mirrors the projection
// cdb-deploy:read returns, secrets already replaced by the placeholder.
window.__deployCalls = [];
window.__revealCalls = [];
window.__quickOpenCalls = [];
window.__quickOpenState = { ok: true, enabled: false, lockedByJsonc: false, source: "default" };
// The theme picker switch is the one row that is ON unless the config says
// otherwise, so its fixture starts enabled with nothing on disk.
window.__pickerCalls = [];
window.__pickerState = { ok: true, enabled: true, lockedByJsonc: null };
// A flag catalog shaped like the real one: two plain switches and one
// value-carrying flag, which must render as a read-only chip instead.
window.__flagCalls = [];
window.__relaunchCalls = 0;
window.__flagCatalog = [
  { id: "1001", note: "Cowork sandbox sessions on the desktop", valueFlag: false, warn: "" },
  { id: "1002", note: "Imagine mode in the composer", valueFlag: false, warn: "" },
  { id: "1003", note: "Model routing weights", valueFlag: true, warn: "" }
];
window.__deployState = {
  ok: true,
  running: "1p",
  persisted: "1p",
  expected: "1p",
  source: "local",
  editable: true,
  locksSignIn: false,
  keepToken: "__cdb_unchanged__",
  paths: {
    userData: "/home/u/.config/Claude",
    threePDir: "/home/u/.config/Claude-3p",
    modeFile: "/home/u/.config/Claude-3p/claude_desktop_config.json",
    libDir: "/home/u/.config/Claude-3p/configLibrary",
    metaFile: "/home/u/.config/Claude-3p/configLibrary/_meta.json",
    etcFile: "/etc/claude-desktop/managed-settings.json"
  },
  managed: { present: false, usable: false, keys: [], provider: null, locksSignIn: false, error: "" },
  local: {
    present: true,
    appliedId: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
    entries: [{ id: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee", name: "Default" }],
    file: "/home/u/.config/Claude-3p/configLibrary/aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee.json",
    values: {
      inferenceProvider: "gateway",
      inferenceGatewayBaseUrl: "http://127.0.0.1:4000",
      inferenceGatewayApiKey: "__cdb_unchanged__",
      inferenceGatewayAuthScheme: "auto",
      inferenceModels: ["claude-opus-4-8", { name: "claude-sonnet-4-6", labelOverride: "Sonnet" }]
    },
    unknown: [],
    selects3p: true
  },
  groups: [
    { key: "connection", label: "Inference & connection" },
    { key: "sandbox", label: "Surfaces, sandbox & tools" }
  ],
  keys: [
    { key: "inferenceProvider", kind: "enum", group: "connection", scope: "3p", label: "Inference provider",
      options: ["gateway", "vertex", "bedrock", "foundry", "anthropic"] },
    { key: "inferenceModels", kind: "models", group: "connection", scope: "3p", label: "Model list" },
    { key: "inferenceGatewayBaseUrl", kind: "text", group: "connection", scope: "3p", only: "gateway",
      label: "Gateway base URL" },
    { key: "inferenceGatewayApiKey", kind: "secret", group: "connection", scope: "3p", only: "gateway",
      label: "Gateway API key" },
    { key: "inferenceGatewayAuthScheme", kind: "enum", group: "connection", scope: "3p", only: "gateway",
      label: "Gateway auth scheme", options: ["bearer", "x-api-key"] },
    { key: "inferenceVertexProjectId", kind: "text", group: "connection", scope: "3p", only: "vertex",
      label: "GCP project ID" },
    { key: "chatTabEnabled", kind: "bool", group: "sandbox", scope: "3p", label: "Chat tab", dflt: false },
    { key: "disableDeploymentModeChooser", kind: "bool", group: "sandbox", scope: "3p",
      label: "Disable claude.ai sign-in", lock: "it overrides the switch above" }
  ]
};
window.claudeAppBindings = {};
// The overlay fixture: a matugen-style hidden template is merged over the
// active theme, and the user's own themes are the other candidates. setOverlay
// records the call and flips what overlay() answers next, like the engine.
window.__overlay = "wallpaper-accent";
window.__overlayCalls = [];
window.__overlays = [
  { name: "wallpaper-accent", displayName: "Wallpaper accent", hidden: true, source: "custom" },
  { name: "my-own", displayName: "My-own", hidden: false, source: "custom" },
  { name: "my-neon", displayName: "My-neon", hidden: false, source: "custom" }
];
// Computer Use on a background display: :0 is the own desktop (never probed),
// :97 a dead socket, :99 a supported Xvfb, wayland-weston unsupported.
window.__cubgBase = { ok: true, present: false, enabled: false, config: null, valid: true, error: null, envKeys: [],
  lockedByJsonc: null, source: "default", path: "/home/u/.config/Claude/claude-desktop-extra.json", own: { display: ":0", wayland: null } };
window.__cubgState = Object.assign({}, window.__cubgBase);
window.__cubgCalls = { set: [], thumb: [], probe: [], test: 0 };
// Computer Use status: the read,
// and what each action answers. Calls are counted so the page's reads can be
// pinned. The pkexec actions carry main's command and what it changes.
window.__cusRows = function (tpm, cloud) {
  return {
    desktop: { status: "ok", fact: "X11 - x11-bridge 0.4.0 ready", note: "Claude's Code sessions see and control your screen through this." },
    tpm: tpm || { status: "action", fact: "present, no access for this user (root:tss 660)", note: "Claude keeps this computer's device identity key in the TPM." },
    cloud: cloud || { status: "action", fact: "device keyless (row_pk_no_row) - TPM not accessible, see above", note: "Cloud tasks reach this screen only through a keyed device." }
  };
};
window.__cusPkEnable = { kind: "pkexec",
  command: "/usr/bin/pkexec /usr/lib/claude-desktop/resources/linux-udev/cdb-tpm-access enable",
  link: "/etc/udev/rules.d/70-claude-desktop-extra-tpm.rules",
  apply: "udevadm control --reload\\nudevadm trigger --action=change --subsystem-match=tpmrm",
  target: "/usr/lib/claude-desktop/resources/linux-udev/70-claude-desktop-extra-tpm.rules",
  rule: 'SUBSYSTEM=="tpmrm", KERNEL=="tpmrm[0-9]*", ACTION!="remove", TAG+="uaccess"',
  undo: "/usr/bin/pkexec /usr/lib/claude-desktop/resources/linux-udev/cdb-tpm-access disable",
  undoManual: "sudo rm -f /etc/udev/rules.d/70-claude-desktop-extra-tpm.rules && sudo udevadm control --reload" };
window.__cusPkDisable = { kind: "pkexec",
  command: "/usr/bin/pkexec /usr/lib/claude-desktop/resources/linux-udev/cdb-tpm-access disable",
  link: "/etc/udev/rules.d/70-claude-desktop-extra-tpm.rules",
  apply: "udevadm control --reload\\nudevadm trigger --action=change --subsystem-match=tpmrm" };
window.__cusKvmPkEnable = { kind: "pkexec",
  command: "/usr/bin/pkexec /usr/lib/claude-desktop/resources/linux-udev/cdb-kvm-access enable",
  link: "/etc/udev/rules.d/70-claude-desktop-extra-kvm.rules",
  apply: "modprobe vhost_vsock\\nudevadm control --reload\\nudevadm trigger --action=change --subsystem-match=misc --sysname-match=kvm --sysname-match=vhost-vsock",
  mlink: "/etc/modules-load.d/claude-desktop-extra-vsock.conf",
  target: "/usr/lib/claude-desktop/resources/linux-udev/70-claude-desktop-extra-kvm.rules",
  rule: 'SUBSYSTEM=="misc", KERNEL=="kvm", ACTION!="remove", TAG+="uaccess"\\nSUBSYSTEM=="misc", KERNEL=="vhost-vsock", ACTION!="remove", TAG+="uaccess"',
  mtarget: "/usr/lib/claude-desktop/resources/linux-udev/claude-desktop-extra-vsock.conf",
  mconf: "vhost_vsock",
  undo: "/usr/bin/pkexec /usr/lib/claude-desktop/resources/linux-udev/cdb-kvm-access disable",
  undoManual: "sudo rm -f /etc/udev/rules.d/70-claude-desktop-extra-kvm.rules /etc/modules-load.d/claude-desktop-extra-vsock.conf && sudo udevadm control --reload" };
window.__cusKvmPkDisable = { kind: "pkexec",
  command: "/usr/bin/pkexec /usr/lib/claude-desktop/resources/linux-udev/cdb-kvm-access disable",
  link: "/etc/udev/rules.d/70-claude-desktop-extra-kvm.rules", apply: "udevadm control --reload",
  mlink: "/etc/modules-load.d/claude-desktop-extra-vsock.conf" };
window.__cusKvmEnable = { ok: true, changed: true, message: "cdb-kvm-access: enabled" };
window.__cusKvmDisable = { ok: true, changed: true, message: "cdb-kvm-access: disabled" };
window.__cuAxState = { ok: true, enabled: false, lockedByJsonc: null };
window.__cuAskState = { ok: true, enabled: true, lockedByJsonc: null };
window.__cuAskSets = [];
window.__cuGlowState = { ok: true, enabled: true, lockedByJsonc: null };
window.__cuGlowSets = [];
window.__cusState = { ok: true, rows: window.__cusRows(), actions: { tpmEnable: window.__cusPkEnable, tpmDisable: null,
  restart: false, resetScreenSharing: false, tssCommand: null } };
window.__cusCalls = { read: 0, enable: 0, disable: 0, reset: 0, kvmEnable: 0, kvmDisable: 0 };
window.__cusEnable = { ok: true, changed: true, message: "cdb-tpm-access: enabled (/etc/udev/rules.d/70-claude-desktop-extra-tpm.rules -> /usr/lib/claude-desktop/resources/linux-udev/70-claude-desktop-extra-tpm.rules)" };
window.__cusDisable = { ok: true, changed: true, message: "cdb-tpm-access: disabled" };
window.__cusReset = { ok: true, lines: ["KWin screen sharing: forgot the remembered choice."] };
window.__cubgProbe = function (k, d) {
  if (d === ":99") return { ok: true, kind: k, display: d, running: true, supported: true, reason: null,
    screens: [{ id: "screen", width: 1280, height: 800 }], size: { width: 1280, height: 800 }, windows: 2,
    wm: { present: true, name: "Xfwm4", via: "xprop" }, clipboard: { tool: "xclip" },
    restrictions: [{ id: "single-instance", text: "Firefox already runs on your desktop." }, { id: "teach", text: "Teach mode is not available on a background display." }] };
  if (d === ":66") return { ok: true, kind: k, display: d, running: true, supported: false,
    reason: "<img src=x onerror=\\"window.__xss=1\\">bridge said no", screens: [{ id: "<b>out</b>", width: 640, height: 480 }],
    size: { width: 640, height: 480 }, windows: 0, wm: { present: true, name: "<scr" + "ipt>window.__xss=2</scr" + "ipt>Evil WM" },
    restrictions: [{ id: "x", text: "<img src=y onerror=\\"window.__xss=3\\">restriction" }] };
  if (d === ":67") return { ok: true, kind: k, display: d, running: null, supported: null, busy: true,
    reason: "busy - too many checks at once, refresh in a moment", restrictions: [] };
  if (d === "wayland-weston") return { ok: true, kind: k, display: d, running: true, supported: false,
    reason: "the compositor does not offer zwlr_virtual_pointer_v1", screens: [{ id: "X", width: 800, height: 600 }],
    size: { width: 800, height: 600 }, windows: null, wm: { present: true, name: null }, restrictions: [] };
  return { ok: true, kind: k, display: d, running: false, supported: false, reason: "not running: Connection refused", restrictions: [] };
};
window.cdbExtra = {
  frostedReplyFieldRead: function () { return Promise.resolve({ok:true, enabled:!!window.__frostedField}); },
  frostedReplyFieldSet: function (on) { window.__frostedField=on; return Promise.resolve({ok:true}); },
  transparentChatComposerRead: function () { return Promise.resolve({ok:true, enabled:!!window.__transparentReply}); },
  transparentChatComposerSet: function (on) { window.__transparentReply=on; return Promise.resolve({ok:true}); },
  githubAlertsRead: function () { return Promise.resolve(window.__ghAlertsState || { ok: true, enabled: !!window.__ghAlertsOn, lockedByJsonc: null }); },
  githubAlertsSet: function (on) { window.__ghAlertsCalls = (window.__ghAlertsCalls || []).concat([on]); window.__ghAlertsOn = on; return Promise.resolve({ ok: true, enabled: on }); },
  githubAlertIconsRead: function () { return Promise.resolve(window.__ghIconsState || { ok: true, enabled: !!window.__ghIconsOn, lockedByJsonc: null }); },
  githubAlertIconsSet: function (on) { window.__ghIconsCalls = (window.__ghIconsCalls || []).concat([on]); window.__ghIconsOn = on; return Promise.resolve({ ok: true, enabled: on }); },
  sidebarSessionsRead: function () { return Promise.resolve(window.__sidebarSessionsState || { ok: true, enabled: !!window.__sidebarSessionsOn, lockedByJsonc: null }); },
  sidebarSessionsSet: function (on) { window.__sidebarSessionsCalls = (window.__sidebarSessionsCalls || []).concat([on]); window.__sidebarSessionsOn = on; return Promise.resolve({ ok: true, enabled: on }); },
  systemInfoRead: function () { return Promise.resolve(window.__sysInfoState || { ok: true, enabled: !!window.__sysInfoOn, lockedByJsonc: null }); },
  systemInfoSet: function (on) { window.__sysInfoCalls = (window.__sysInfoCalls || []).concat([on]); window.__sysInfoOn = on; return Promise.resolve({ ok: true, enabled: on }); },
  systemInfoUnitRead: function () { return Promise.resolve(window.__sysUnitState || { ok: true, unit: window.__sysUnit || "F", lockedByJsonc: null }); },
  systemInfoUnitSet: function (u) { window.__sysUnitCalls = (window.__sysUnitCalls || []).concat([u]); if (window.__sysUnitFail) return Promise.resolve({ ok: false, error: "disk full" }); window.__sysUnit = u; return Promise.resolve({ ok: true, unit: u }); },
  themesList: stub({ ok: true, entries: window.__themes, active: "mario",
    configPath: "/home/u/.config/Claude/claude-desktop-extra.jsonc",
    savePath: "/home/u/.config/Claude/claude-desktop-extra.json" }),
  themesApply: function () {
    return Promise.resolve({ ok: true, saved: "/home/u/.config/Claude/claude-desktop-extra.jsonc" });
  },
  themesOverlay: function () { return Promise.resolve({ ok: true, overlay: window.__overlay }); },
  themesOverlays: function () { return Promise.resolve({ ok: true, entries: window.__overlays }); },
  themesSetOverlay: function (name) {
    window.__overlayCalls.push(name);
    window.__overlay = name || null;
    return Promise.resolve({ ok: true, overlay: window.__overlay, changed: true,
      saved: "/home/u/.config/Claude/claude-desktop-extra.jsonc" });
  },
  flagsCatalog: function () {
    return Promise.resolve({ ok: true, count: window.__flagCatalog.length, entries: window.__flagCatalog });
  },
  flagsRead: stub({ ok: true, storeSeen: true,
    server: { "1002": { on: true, value: true }, "1003": { on: true, value: 3 } },
    effective: { "1002": { on: true, value: true }, "1003": { on: true, value: 3 } },
    overridesJson: {}, overridesJsonc: {}, builtins: {},
    paths: { json: "/home/u/.config/Claude/claude-desktop-extra.json",
             jsonc: "/home/u/.config/Claude/claude-desktop-extra.jsonc",
             userData: "/home/u/.config/Claude" } }),
  flagsSet: function (id, value) {
    window.__flagCalls.push(id + "=" + value);
    return Promise.resolve({ ok: true });
  },
  flagsUnset: stub({ ok: true }),
  appRelaunch: function () {
    window.__relaunchCalls++;
    return Promise.resolve({ ok: true });
  },
  quickOpenRead: function () { return Promise.resolve(window.__quickOpenState || { ok: true, enabled: false, lockedByJsonc: false, source: "default" }); },
  quickOpenSet: function (enabled) { window.__quickOpenCalls = (window.__quickOpenCalls || []).concat([enabled]); return Promise.resolve({ ok: true, enabled: enabled }); },
  // Custom models: the read carries the config summary the state line is built
  // from (how many models, from how many providers, which of them lack a key).
  customModelsRead: function () { return Promise.resolve(window.__customModelsState || { ok: true, enabled: false, configured: true, lockedByJsonc: false, source: "default", surfaces: ["code"], models: 2, providers: [{ id: "deepseek", models: 2, keyOk: true }] }); },
  customModelsSet: function (enabled) { window.__customModelsCalls = (window.__customModelsCalls || []).concat([enabled]); return Promise.resolve({ ok: true, enabled: enabled, configured: true, models: 2, providers: [{ id: "deepseek", models: 2, keyOk: true }] }); },
  // The Models panel: one editable provider with a model, one locked (.jsonc)
  // provider without a key. Writes are recorded and answered with the same
  // state, which is what the panel redraws from.
  customModelsConfig: function () { return Promise.resolve(window.__cmConfig); },
  customModelsProviderSet: function (p) { window.__cmProviderPayloads = (window.__cmProviderPayloads || []).concat([JSON.parse(JSON.stringify(p))]); window.__cmWrites =(window.__cmWrites || []).concat(["provider-set:" + p.id + ":" + p.baseUrl + ":" + (p.apiKey ? "key" : "nokey") + ":" + p.preset + ":" + p.modelsUrl + ":" + (p.effort ? p.effort.join("/") : "-")]); return Promise.resolve(window.__cmConfig); },
  customModelsModelsList: function (pid) { window.__cmWrites = (window.__cmWrites || []).concat(["list:" + pid]); return Promise.resolve(window.__cmModelsList || { ok: true, source: "https://api.deepseek.com/v1/models", models: [{ id: "deepseek-flash", name: "deepseek-flash" }, { id: "deepseek-v4-pro", name: "deepseek-v4-pro" }] }); },
  customModelsWebSearchSet: function (v) { window.__cmWrites = (window.__cmWrites || []).concat(["websearch-set:" + v]); return Promise.resolve(window.__cmConfig); },
  customModelsSmallFastSet: function (v) { window.__cmWrites = (window.__cmWrites || []).concat(["smallfast-set:" + v]); return Promise.resolve(window.__cmConfig); },
  customModelsProviderDelete: function (id) { window.__cmWrites = (window.__cmWrites || []).concat(["provider-delete:" + id]); return Promise.resolve(window.__cmConfig); },
  customModelsModelSet: function (pid, m) { window.__cmModelPayloads = (window.__cmModelPayloads || []).concat([[pid, JSON.parse(JSON.stringify(m))]]); window.__cmWrites = (window.__cmWrites || []).concat(["model-set:" + pid + ":" + m.id + ":" + m.name + ":" + m.thinking + ":" + m.vision + ":" + m.effortDefault + ":" + m.webSearch + (m.context ? ":" + m.context : "")]); if ("agent" in m) window.__cmWrites.push("model-agent:" + pid + ":" + m.id + ":" + m.agent + ":" + m.agentName + ":" + m.agentDescription + ":" + m.agentPrompt); return Promise.resolve(window.__cmConfig); },
  customModelsSubagentSet: function (v) { window.__cmWrites = (window.__cmWrites || []).concat(["subagent-set:" + v]); return Promise.resolve(window.__cmConfig); },
  customModelsPreferRemoteControlSet: function (v) { window.__cmRcPayloads = (window.__cmRcPayloads || []).concat([v]); window.__cmWrites = (window.__cmWrites || []).concat(["prefer-rc-set:" + v]); return Promise.resolve(window.__cmConfig); },
  customModelsAnnounceSet: function (v) { window.__cmWrites = (window.__cmWrites || []).concat(["announce-set:" + v]); return Promise.resolve(window.__cmConfig); },
  customModelsModelDelete: function (pid, mid) { window.__cmWrites = (window.__cmWrites || []).concat(["model-delete:" + pid + ":" + mid]); return Promise.resolve(window.__cmConfig); },
  customModelsTest: function (id) { window.__cmWrites = (window.__cmWrites || []).concat(["test:" + id]); return Promise.resolve(window.__cmTestReply || { ok: true, status: 200, model: "deepseek-flash" }); },
  customModelsEffortProbe: function (pid, mid) { window.__cmWrites = (window.__cmWrites || []).concat(["probe:" + pid + ":" + mid]); return Promise.resolve({ ok: true, accepted: ["low", "max"], rejected: { medium: "x", high: "x", xhigh: "x" } }); },
  // Load large sessions in full. Without these two the row is silently skipped
  // (renderToggleRow answers nothing when its bridge half is missing), so a
  // harness that omits them would pass while never rendering the row.
  sessionStartAlwaysAllowRead: function () { return Promise.resolve({ ok: true, enabled: window.__ssOn === true, lockedByJsonc: null, grants: window.__ssGrants === undefined ? 2 : window.__ssGrants }); },
  sessionStartAlwaysAllowSet: function (enabled) { window.__ssCalls = (window.__ssCalls || []).concat([enabled]); window.__ssOn = enabled; return Promise.resolve({ ok: true, enabled: enabled }); },
  sessionStartAlwaysAllowForget: function () { window.__ssGrants = 0; window.__ssForgets = (window.__ssForgets || 0) + 1; return Promise.resolve({ ok: true, enabled: window.__ssOn === true, grants: 0 }); },
  autoFixAuthorRead: function () { return Promise.resolve({ ok: true, entries: [], lockedByJsonc: false }); },
  codeInstructionsRead: function () { return Promise.resolve({ ok: true, text: "", max: 50000, warning: null, lockedByJsonc: false }); },
  codeInstructionsSet: function (text) {
    (window.__instrCalls || (window.__instrCalls = [])).push(text);
    return Promise.resolve(text === "bad" ? { ok: false, error: "nope" } : { ok: true, text: text.trim() ? text : "", max: 50000, warning: null });
  },
  autoFixAuthorSet: function (entries) {
    (window.__authorCalls || (window.__authorCalls = [])).push(entries);
    return Promise.resolve(entries.indexOf("invalid") !== -1 ? { ok: false, error: "Invalid host/login" } : { ok: true, entries: entries });
  },
  transcriptLimitsRead: function () { return Promise.resolve(window.__tlState || { ok: true, enabled: false, lockedByJsonc: false, source: "default", mainMiB: 256, subagentMiB: 192, activeNow: false, activeMainMiB: null, activeSubagentMiB: null, pendingRestart: false }); },
  // Answers pendingRestart the way the main side does: owed while the saved
  // switch differs from what the running app was started with (activeNow).
  allowNonAnthropicModelsRead: function () { return Promise.resolve({ ok: true, enabled: false, activeNow: false, lockedByJsonc: false, source: "default" }); },
  allowNonAnthropicModelsSet: function (enabled) { return Promise.resolve({ ok: true, enabled: enabled, pendingRestart: enabled !== false }); },
  transcriptLimitsSet: function (enabled) {
    window.__tlCalls = (window.__tlCalls || []).concat([enabled]);
    var running = !!(window.__tlState && window.__tlState.activeNow);
    return Promise.resolve({ ok: true, enabled: enabled, pendingRestart: enabled !== running });
  },
  // The two window modes. Three fields the page treats as three different
  // facts, so a fixture that conflated any of them could not tell the states
  // apart: "enabled" is the SAVED setting, "active" what this window was built
  // with (null = no window existed when it was read), and "envForced" a
  // launcher flag that decides this run whatever is saved.
  windowControlsRead: function () { return Promise.resolve(window.__wcState || { ok: true, enabled: false, active: false, lockedByJsonc: false, source: "default", envForced: false }); },
  windowControlsSet: function (enabled) { window.__wcCalls = (window.__wcCalls || []).concat([enabled]); return Promise.resolve({ ok: true, enabled: enabled, path: "/tmp/window-controls.json" }); },
  nativeTitlebarRead: function () { return Promise.resolve(window.__ntState || { ok: true, enabled: false, active: false, lockedByJsonc: false, source: "default", envForced: false }); },
  nativeTitlebarSet: function (enabled) { window.__ntCalls = (window.__ntCalls || []).concat([enabled]); return Promise.resolve({ ok: true, enabled: enabled, path: "/tmp/window-controls.json" }); },
  // Transparent window: the switch plus the live transparency slider. "active"
  // is what this window was built with, the level* fields say who decides the
  // value (.jsonc lock, env variable, by name) so the slider can refuse.
  windowTransparencyRead: function () { return Promise.resolve(window.__wtState || { ok: true, enabled: false, active: false, level: 0.2, levelSource: "default", levelSetBy: "windowTransparencyLevel", levelLocked: false, levelEnvForced: false, lockedByJsonc: false, source: "default", envForced: false, nativeTitlebar: false }); },
  windowTransparencySet: function (enabled) { window.__wtCalls = (window.__wtCalls || []).concat([enabled]); return Promise.resolve({ ok: true, enabled: enabled, path: "/tmp/wt.json" }); },
  windowTransparencyLevelPreview: function (v) { window.__wtlPreview = (window.__wtlPreview || []).concat([v]); return Promise.resolve({ ok: true, level: v, live: 1 }); },
  windowTransparencyLevelSet: function (v) { window.__wtlSet = (window.__wtlSet || []).concat([v]); return Promise.resolve({ ok: true, level: v, path: "/tmp/wt.json" }); },
  autoArchiveGraceRead: function () { return Promise.resolve(window.__archiveGraceState || { ok: true, minutes: 0, lockedByJsonc: null }); },
  autoArchiveGraceSet: function (minutes) { window.__archiveGraceCalls = (window.__archiveGraceCalls || []).concat([minutes]); return Promise.resolve({ ok: true, minutes: minutes }); },
  // Wake Auto-fix sessions when a PR is ready to merge: opt-in, live.
  autoFixMergeReadyRead: function () { return Promise.resolve(window.__afmrState || { ok: true, enabled: false, lockedByJsonc: null }); },
  autoFixMergeReadySet: function (enabled) { window.__afmrCalls = (window.__afmrCalls || []).concat([enabled]); return Promise.resolve({ ok: true, enabled: enabled, path: "/tmp/afmr.json" }); },
  // wlroots-bridge on other Wayland compositors (#400): opt-in, after a restart.
  cuWlrRead: function () { return Promise.resolve(window.__cuWlrState || { ok: true, enabled: false, lockedByJsonc: null, setting: false, eligible: true, session: "labwc Wayland" }); },
  cuWlrSet: function (enabled) {
    window.__cuWlrCalls = (window.__cuWlrCalls || []).concat([enabled]);
    return Promise.resolve({ ok: true, enabled: enabled, path: "/tmp/cu-wlr.json" });
  },
  // Escape stops Computer Use: the one Computer Use row in Community Features (opt-in).
  cuEscRead: function () { return Promise.resolve(window.__cuEscState || { ok: true, enabled: false, lockedByJsonc: null }); },
  cuEscSet: function (enabled) {
    window.__cuEscCalls = (window.__cuEscCalls || []).concat([enabled]);
    // One stored setting behind both rows (Community Features and Computer Use).
    window.__cuEscState = { ok: true, enabled: enabled === true, lockedByJsonc: null };
    return Promise.resolve({ ok: true, enabled: enabled, path: "/tmp/cu-esc.json" });
  },
  pickerRead: function () { return Promise.resolve(window.__pickerState); },
  pickerSet: function (enabled) {
    window.__pickerCalls.push(enabled);
    return Promise.resolve({ ok: true, enabled: enabled, path: "/tmp/picker.json" });
  },
  customShortcutsRead: function () {
    if (!window.__scState) {
      window.__scState = {
        ok: true,
        enabled: false,
        enabledLocked: false,
        lockedByJsonc: false,
        source: "default",
        activeCount: 0,
        boundCount: 0,
        cliFlag: "--trigger-shortcut",
        session: { sessionType: "x11", isWayland: false, desktop: "XFCE", family: "xfce", portalProbed: true, portalAvailable: true, portalVersion: 0, globalSupported: true, note: "X11 (XFCE) - both in-app and global shortcuts work natively." },
        actions: [
          { id: "voiceMode", slug: "voice-mode", title: "Voice mode in current chat", description: "Open or exit Voice mode in the chat you have open.", accelerator: "", scope: "app", locked: false, globalStatus: null },
          { id: "newVoiceChat", slug: "new-voice-chat", title: "New voice chat", description: "Open a new chat thread and start Voice mode immediately.", accelerator: "", scope: "app", locked: false, globalStatus: null },
          { id: "readAloud", slug: "read-aloud", title: "Read aloud latest reply", description: "Start, pause, or resume Read Aloud on Claude's newest reply.", accelerator: "", scope: "app", locked: false, globalStatus: null },
          { id: "sendNow", slug: "send-now", title: "Send queued message now", description: "Click \\"Send now\\" on a queued message so Claude reads it immediately instead of waiting for the current turn.", accelerator: "", scope: "app", locked: false, globalStatus: null },
          { id: "cancelQuickWrite", slug: "cancel-quick-write", title: "Cancel Quick write", description: "Cancel a running Quick write: nothing is typed.", note: "sway gives apps no Global keys.", accelerator: "", scope: "global", globalOnly: true, locked: false, globalStatus: null }
        ]
      };
    }
    var st = window.__scState;
    st.boundCount = st.actions.filter(function (a) { return !!a.accelerator; }).length;
    st.activeCount = st.enabled ? st.boundCount : 0;
    st.holdKeys = window.__hold || null;
    return Promise.resolve(JSON.parse(JSON.stringify(st)));
  },
  customShortcutsSet: function (enabled) {
    window.cdbExtra.customShortcutsRead();
    window.__scState.enabled = enabled === true;
    return window.cdbExtra.customShortcutsRead();
  },
  customShortcutsBind: function (actionId, accel) {
    window.cdbExtra.customShortcutsRead();
    var a = String(accel || "").trim();
    if (a === "Ctrl+C") return Promise.resolve({ ok: false, error: '"Ctrl+C" is reserved for standard app or editing shortcuts' });
    var act = window.__scState.actions.find(function (x) { return x.id === actionId; });
    if (!act) return Promise.resolve({ ok: false, error: "Unknown shortcut action" });
    act.accelerator = a;
    if (a && !window.__scState.enabledLocked) window.__scState.enabled = true;
    return window.cdbExtra.customShortcutsRead();
  },
  customShortcutsScope: function (actionId, scope) {
    window.cdbExtra.customShortcutsRead();
    var act = window.__scState.actions.find(function (x) { return x.id === actionId; });
    if (!act) return Promise.resolve({ ok: false, error: "Unknown shortcut action" });
    act.scope = scope === "global" ? "global" : "app";
    return window.cdbExtra.customShortcutsRead();
  },
  customShortcutsReset: function () {
    window.cdbExtra.customShortcutsRead();
    window.__scState.actions.forEach(function (a) { a.accelerator = ""; a.scope = a.globalOnly ? "global" : "app"; });
    return window.cdbExtra.customShortcutsRead();
  },
  customShortcutsHoldRead: function () {
    window.__holdReads = (window.__holdReads || 0) + 1;
    return Promise.resolve({ ok: true, holdKeys: window.__hold });
  },
  customShortcutsHoldBind: function (role, key) {
    window.__holdCalls.push([role, key]);
    if (key === "D") return Promise.resolve({ ok: false, error: "You need this key for typing." });
    if (window.__holdStore === false) return Promise.resolve({ ok: false, ended: true, error: "The settings file cannot be written." });
    return window.cdbExtra.customShortcutsRead();
  },
  customShortcutsHoldApply: function () {
    window.__holdCalls.push("apply");
    window.__hold.asking = true;
    return window.cdbExtra.customShortcutsRead();
  },
  customShortcutsRecording: function (active) {
    window.__scRecCalls = (window.__scRecCalls || []).concat([active === true]);
    return Promise.resolve({ ok: true, recording: active === true });
  },
  paths: stub({ ok: true, paths: {
    json: "/home/u/.config/Claude/claude-desktop-extra.json",
    jsonc: "/home/u/.config/Claude/claude-desktop-extra.jsonc",
    userData: "/home/u/.config/Claude" } }),
  deployRead: function () { return Promise.resolve(window.__deployState); },
  deployMode: function (mode) {
    window.__deployCalls.push("mode:" + mode);
    return Promise.resolve({ ok: true, mode: mode, expected: mode, path: "/tmp/claude_desktop_config.json" });
  },
  deploySet: function (key, value) {
    window.__deployCalls.push("set:" + key + "=" + JSON.stringify(value));
    return Promise.resolve({ ok: true, path: "/tmp/cfg.json", value: value });
  },
  deployClear: function () {
    window.__deployCalls.push("clear");
    return Promise.resolve({ ok: true, cleared: 4, expected: "1p" });
  },
  deployApply: function (id) {
    window.__deployCalls.push("apply:" + id);
    return Promise.resolve({ ok: true, appliedId: id, expected: "1p" });
  },
  deployRaw: stub({ ok: true, text: "{}", file: "/tmp/cfg.json", unknown: [], editable: true }),
  reveal: function (name, how) {
    window.__revealCalls.push(name + ":" + how);
    return Promise.resolve({ ok: true, opened: "/tmp/" + name, mode: how === "folder" ? "folder" : "file" });
  },
  deploySaveRaw: stub({ ok: true, path: "/tmp/cfg.json" }),
  // The Ollama line (issue #377): records how many arguments the page passed
  // (it must pass none) and answers window.__deployOllama.
  deployOllama: function () {
    window.__deployOllamaCalls = (window.__deployOllamaCalls || []).concat([arguments.length]);
    return Promise.resolve({ ok: true, ollama: window.__deployOllama || null });
  },
  cuBackgroundRead: function () { return Promise.resolve(window.__cubgState); },
  cuBackgroundSet: function (cfg) {
    window.__cubgCalls.set.push(JSON.stringify(cfg));
    if (cfg.display) window.__cubgState = Object.assign({}, window.__cubgState, { present: true, enabled: cfg.enabled,
      config: { enabled: cfg.enabled, kind: cfg.kind, display: cfg.display } });
    return Promise.resolve({ ok: true, config: window.__cubgState.config, valid: true, envDropped: false });
  },
  cuBackgroundCandidates: function () {
    return Promise.resolve({ ok: true, own: { display: ":0", wayland: null }, candidates: [
      { kind: "x11", display: ":0", own: true, selectable: false, label: "your desktop" },
      { kind: "x11", display: ":97", own: false, selectable: true, label: "X11 display :97" },
      { kind: "x11", display: ":66", own: false, selectable: true, label: "X11 display :66" },
      { kind: "x11", display: ":67", own: false, selectable: true, label: "X11 display :67" },
      { kind: "x11", display: ":99", own: false, selectable: true, label: "X11 display :99" },
      { kind: "wlroots", display: "wayland-weston", own: false, selectable: true, label: "Wayland socket wayland-weston" }] });
  },
  cuBackgroundProbe: function (k, d) { window.__cubgCalls.probe.push(d); return Promise.resolve(window.__cubgProbe(k, d)); },
  cuBackgroundThumbnail: function (k, d) {
    window.__cubgCalls.thumb.push(d);
    return Promise.resolve({ ok: true, dataUrl: "data:image/png;base64,iVBORw0KGgo=", width: 480, height: 300 });
  },
  cuBackgroundTest: function () {
    window.__cubgCalls.test++;
    return Promise.resolve({ ok: true, display: ":99", dataUrl: "data:image/png;base64,iVBORw0KGgo=", steps: [
      { name: "screens", ok: true, ms: 3, detail: "1280x800" }, { name: "screenshot", ok: true, ms: 30, detail: "1280x800" },
      { name: "pointer-move", ok: true, ms: 3, detail: "640,400<img src=z onerror=\\"window.__xss=4\\">" }] });
  },
  cuBackgroundTools: function () {
    return Promise.resolve({ ok: true, tools: { Xvfb: "/usr/bin/Xvfb", Xephyr: null, sway: "/usr/bin/sway", labwc: null,
      xfwm4: "/usr/bin/xfwm4", openbox: null, i3: null, x11vnc: null, wayvnc: null, xclip: "/usr/bin/xclip", xsel: null,
      "wl-copy": null, "wl-paste": null, xprop: "/usr/bin/xprop" } });
  },
  cuAxRead: function () { return Promise.resolve(window.__cuAxState); },
  cuAskRead: function () { return Promise.resolve(window.__cuAskState); },
  cuGlowRead: function () { return Promise.resolve(window.__cuGlowState); },
  cuGlowSet: function (v) { window.__cuGlowSets.push(v); window.__cuGlowState = Object.assign({}, window.__cuGlowState, { enabled: v === true }); return Promise.resolve({ ok: true, enabled: v === true }); },
  cuAskSet: function (v) { window.__cuAskSets.push(v); window.__cuAskState = Object.assign({}, window.__cuAskState, { enabled: v === true }); return Promise.resolve({ ok: true, enabled: v === true }); },
  cuAxSet: function (v) { window.__cuAxState = Object.assign({}, window.__cuAxState, { enabled: v === true }); return Promise.resolve({ ok: true, enabled: v === true }); },
  cuStatusRead: function () { window.__cusCalls.read++; return Promise.resolve(window.__cusState); },
  cuStatusTpmEnable: function () { window.__cusCalls.enable += arguments.length ? 100 : 1; return Promise.resolve(window.__cusEnable); },
  cuStatusTpmDisable: function () { window.__cusCalls.disable += arguments.length ? 100 : 1; return Promise.resolve(window.__cusDisable); },
  cuStatusResetScreenSharing: function () { window.__cusCalls.reset += arguments.length ? 100 : 1; return Promise.resolve(window.__cusReset); },
  cuStatusKvmEnable: function () { window.__cusCalls.kvmEnable = (window.__cusCalls.kvmEnable || 0) + (arguments.length ? 100 : 1); return Promise.resolve(window.__cusKvmEnable); },
  cuStatusKvmDisable: function () { window.__cusCalls.kvmDisable = (window.__cusCalls.kvmDisable || 0) + (arguments.length ? 100 : 1); return Promise.resolve(window.__cusKvmDisable); },
  jiraPrefRead: stub({ ok: true, enabled: true, locked: false, site: "https://acme.atlassian.net", email: "dev@example.com", tokenSet: true, keyringOk: true,
    keyringBackend: "gnome_libsecret", template: "", defaultTemplate: "Work on {{key}}",
    scopes: [{ name: "Basic", scopes: ["read:jira-work", "read:jira-user", "write:jira-work"] }, { name: "Board and Backlog", scopes: ["read:board-scope:jira-software", "read:project:jira"] },
      { name: "Scrum boards only, untested", scopes: ["read:sprint:jira-software"] }] }),
  jiraPrefSet: function (f) { window.__jiraSets = (window.__jiraSets || []).concat([f]); return Promise.resolve(window.__jiraSetRes || { ok: true }); },
  jiraPrefTest: stub({ ok: true, displayName: "Ada", token: "scoped", checks: [
    { feature: "Tickets", state: "ok", text: "OK" },
    { feature: "Board and Backlog", state: "failed", text: "Probably missing read:board-scope:jira-software (inferred). The list groups by status instead." },
    { feature: "Board view columns", state: "not-checked", text: "Not checked: no project with a board" }] }),
  diag: function (m) { diags.push(String(m)); return Promise.resolve({ ok: true }); }
};
</script>
<script>
${name === "windows" ? 'Object.defineProperty(navigator, "platform", { get: function () { return "Win32"; } });' : ""}
</script>
<script>
// Exactly how the main process delivers it: the source as one evaluated string,
// whose value is the status line executeJavaScript() logs.
var __status = eval(${JSON.stringify(PAGE_JS)});
</script>
<script>
${DRIVER}
(async function () {
  await sleep(250);
  try { await run(); } catch (e) { results.push("FAIL driver threw: " + (e && e.stack || e)); }
  var pre = document.getElementById("cdb-results");
  pre.textContent = "CDB-BEGIN\\n" + results.join("\\n") + "\\nCDB-END\\nCDB-PAYLOADS " +
    JSON.stringify({ providers: window.__cmProviderPayloads || [], models: window.__cmModelPayloads || [], preferRc: window.__cmRcPayloads || [], cuWlr: window.__cuWlrPayloads || [] });
  document.title = "done";
})();
</script>
</body></html>`;
}

// --- runner ----------------------------------------------------------------

if (!CHROMIUM) {
  console.error("no chromium/chrome binary found - pass --chromium PATH");
  process.exit(2);
}

const dir = mkdtempSync(join(tmpdir(), "cdb-extra-dom-"));
const scenarios = [
  ["real", FIXTURE_REAL(true, false)],
  ["real-classonly", FIXTURE_REAL(false, false)],
  ["real-ambiguous", FIXTURE_REAL(false, true)],
  ["real-nested", FIXTURE_REAL(true, false, true)],
  ["real-classonly-nested", FIXTURE_REAL(false, false, true)],
  ["real-grid", FIXTURE_REAL(true, false, "grid")],
  ["real-deepgrid", FIXTURE_REAL(true, false, "deepgrid")],
  ["es-testid", FIXTURE_ES(true)],
  ["es-labels", FIXTURE_ES(false)],
  ["no-headers", FIXTURE_NO_HEADERS],
  ["bare", FIXTURE_BARE],
  ["windows", FIXTURE_REAL(true, false)]
];

let pass = 0;
let fail = 0;
let realPayloads = null;
for (const [name, fixture] of scenarios) {
  const file = join(dir, name + ".html");
  writeFileSync(file, html(fixture, name), "utf8");
  let dump = "";
  try {
    // Virtual time, so the budget costs no wall clock: it only has to cover the
    // sum of the driver's sleep() calls in the longest scenario.
    // 60 s: the background-display setup page tests (issue #300), the Models link tests and the two flag rows of the Computer Use page.
    dump = execFileSync(CHROMIUM, [
      "--headless", "--disable-gpu", "--no-sandbox", "--hide-scrollbars",
      "--window-size=1000,700", "--virtual-time-budget=60000",
      "--dump-dom", "file://" + file
    ], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"] });
  } catch (e) {
    console.error(`[${name}] chromium failed: ${e.message}`);
    fail++;
    continue;
  }
  const m = dump.match(/CDB-BEGIN\n([\s\S]*?)\nCDB-END/);
  if (!m) {
    console.error(`[${name}] the page never reported results - the installer or the driver threw`);
    fail++;
    continue;
  }
  const lines = m[1].split("\n").filter(Boolean).map(unescapeHtml);
  if (name === "real") {
    const pm = dump.match(/CDB-PAYLOADS ([^\n<]*)/);
    try { realPayloads = JSON.parse(unescapeHtml(pm[1])); } catch (e) { realPayloads = null; }
  }
  let n = 0;
  for (const line of lines) {
    if (line.startsWith("PASS")) { pass++; n++; continue; }
    fail++;
    console.error(`[${name}] ${line}`);
  }
  console.log(`[${name}] ${n}/${lines.length} assertions passed`);
}

// --- the page's own payloads through the REAL bridge into the REAL handlers ----
// The scenarios above fake window.cdbExtra, and the main harness calls the IPC
// handlers directly: a field the bridge drops (noKey once did) passes both.
// Here the objects the page built in the "real" scenario go through
// js/extra_settings_bridge.js to the handlers of js/custom_models_main.js, and
// what main stored and answers is checked.
{
  const out = [];
  const check = (c, n) => out.push((c ? "PASS " : "FAIL ") + n);
  if (!realPayloads) check(false, "the real scenario reported the page's payloads");
  else {
    const profile = mkdtempSync(join(tmpdir(), "cdb-cm-pipe-"));
    const handlers = {};
    const nodeRequire = createRequire(import.meta.url);
    const electron = { app: { getPath: () => profile, on: () => {} }, ipcMain: { handle: (ch, fn) => { handlers[ch] = fn; } } };
    const sandbox = { require: (m) => (m === "electron" ? electron : nodeRequire(m)),
      process: { platform: "linux", env: {}, pid: process.pid, getuid: () => process.getuid() },
      console: { log() {}, warn() {}, error() {} }, setTimeout, clearTimeout, Buffer, URL, AbortController,
      fetch: (url, init) => sandbox.__fetch(String(url), init) };
    sandbox.__fetch = () => Promise.reject(new Error("no network in this test"));
    sandbox.globalThis = sandbox;
    sandbox.__cdbDiag = () => {};
    const mctx = vm.createContext(sandbox);
    vm.runInContext(readFileSync(join(ROOT, "js/sender_guard.js"), "utf8"), mctx);
    vm.runInContext(readFileSync(join(ROOT, "js/ollama_probe.js"), "utf8"), mctx);
    vm.runInContext(readFileSync(join(ROOT, "js/custom_models_main.js"), "utf8"), mctx);
    const ev = { sender: { getURL: () => "https://claude.ai/code", isDestroyed: () => false } };
    let bridge = null;
    const bsb = { console, require: (m) => {
      if (m !== "electron") throw new Error("unexpected require " + m);
      return { contextBridge: { exposeInMainWorld: (n, a) => { bridge = a; } },
        ipcRenderer: { invoke: (ch, ...args) => (handlers[ch] ? Promise.resolve(handlers[ch](ev, ...args)) : Promise.resolve({ ok: false, error: "no handler " + ch })) } };
    } };
    vm.runInNewContext(readFileSync(join(ROOT, "js/extra_settings_bridge.js"), "utf8"), vm.createContext(bsb));
    const stored = () => { try { return JSON.parse(readFileSync(join(profile, "claude-desktop-extra.json"), "utf8")).customModels || { providers: [] }; } catch (e) { return { providers: [] }; } };
    const ollama = realPayloads.providers.filter((p) => p.id === "ollama").pop();
    check(!!ollama && ollama.noKey === true, "the page built an Ollama provider payload with noKey: true");
    if (ollama) {
      const r = await bridge.customModelsProviderSet(ollama);
      const sp = stored().providers.find((p) => p.id === "ollama");
      check(!!sp && sp.noKey === true, "provider-set through the bridge stores noKey: true: " + JSON.stringify(sp || r));
      const dp = r && r.providers && r.providers.find((p) => p.id === "ollama");
      check(!!dp && dp.noKey === true && dp.keyOk === true && dp.keyNotNeeded === true && dp.noKeyRemote === false,
        "and the answer the page reads says keyless, key fine, not needed: " + JSON.stringify(dp && { noKey: dp.noKey, keyOk: dp.keyOk, keyNotNeeded: dp.keyNotNeeded }));
      const mm = realPayloads.models.filter((x) => x[0] === "ollama").pop();
      check(!!mm && mm[1].context === "128k", "the page built a 128k model payload for it");
      if (mm) {
        const rm = await bridge.customModelsModelSet(mm[0], mm[1]);
        const pm = rm && rm.providers && rm.providers.find((p) => p.id === "ollama");
        check(!!pm && pm.models.length === 1 && pm.models[0].alias === "claude-qwen3.5:4b" && pm.models[0].context === "128k",
          "model-set through the bridge stores the model at 128k: " + JSON.stringify(pm && pm.models[0] && { alias: pm.models[0].alias, context: pm.models[0].context }));
        check(typeof rm.sharedContext === "number" && rm.routing && typeof rm.routing.ok === "boolean",
          "the answer carries sharedContext and routing for the page: " + JSON.stringify({ sharedContext: rm.sharedContext, routing: rm.routing }));
        // Issue #377: the test's Ollama context comes back through the bridge.
        const asked = [];
        sandbox.__fetch = (url) => {
          asked.push(url);
          return Promise.resolve(new Response(JSON.stringify(/\/api\/ps$/.test(url)
            ? { models: [{ name: "qwen3.5:4b", model: "qwen3.5:4b", size: 100, size_vram: 100, context_length: 4096 }] } : { id: "msg" }), { status: 200 }));
        };
        const tr = await bridge.customModelsTest("ollama");
        check(tr && tr.ok === true && tr.ollama && tr.ollama.context === 4096 && tr.ollama.gpuPercent === 100 && tr.ollama.window === 128000 &&
          asked.join(" ") === "http://localhost:11434/v1/messages http://localhost:11434/api/ps",
          "provider-test through the bridge returns Ollama's context for the page: " + JSON.stringify(tr) + " " + asked.join(" "));
        sandbox.__fetch = () => Promise.reject(new Error("no network in this test"));
      }
    }
    // A model the page sent with an explicit context that differs from the provider's.
    const ds = realPayloads.providers.filter((p) => p.id === "ds2").pop();
    const dm = realPayloads.models.filter((x) => x[0] === "deepseek" && x[1].context === "both").pop();
    if (ds && dm) {
      await bridge.customModelsProviderSet(Object.assign({}, ds, { id: "deepseek" }));
      await bridge.customModelsModelSet(dm[0], dm[1]);
      const sm = stored().providers.find((p) => p.id === "deepseek").models.find((m) => m.id === dm[1].id);
      check(!!sm && sm.context === "both" && sm.agent && sm.agent.name === dm[1].agentName.toLowerCase(),
        "a model's context and sub-agent fields reach main through the bridge: " + JSON.stringify(sm));
    } else check(false, "the page built a deepseek provider and a \"both\" model payload");
    // Issue #379: the "Prefer Remote Control in new sessions" switch, with the
    // value the page itself sent, through the bridge into cdb-cm:prefer-rc-set.
    const rc = (realPayloads.preferRc || []).filter((v) => v === true).pop();
    check(rc === true, "the page sent true for Prefer Remote Control in new sessions: " + JSON.stringify(realPayloads.preferRc));
    if (rc === true) {
      const r = await bridge.customModelsPreferRemoteControlSet(rc);
      check(stored().preferRemoteControl === true && r && r.preferRemoteControl === true && r.preferRemoteControlLocked === false,
        "prefer-rc-set through the bridge stores preferRemoteControl: true and answers it: " + JSON.stringify(r && { preferRemoteControl: r.preferRemoteControl, locked: r.preferRemoteControlLocked, error: r.error }));
      const off = await bridge.customModelsPreferRemoteControlSet(false);
      check(!("preferRemoteControl" in stored()) && off && off.preferRemoteControl === false, "and false drops the key again");
    }
    rmSync(profile, { recursive: true, force: true });
  }
  let n = 0;
  for (const line of out) {
    if (line.startsWith("PASS")) { pass++; n++; } else { fail++; console.error("[bridge-pipeline] " + line); }
  }
  console.log(`[bridge-pipeline] ${n}/${out.length} assertions passed`);
}

// The same for the wlroots switch (#400): the page's two values through the real
// bridge into js/extra_settings_main.js, then the config file read by the real
// preamble (js/cu_mode_preamble.js, run whole) as the app does at start.
{
  const out = [];
  const check = (c, n) => out.push((c ? "PASS " : "FAIL ") + n);
  const sent = (realPayloads && realPayloads.cuWlr) || [];
  check(JSON.stringify(sent) === "[true,false]", "the page sent true, then false: " + JSON.stringify(sent));
  const profile = mkdtempSync(join(tmpdir(), "cdb-wlr-pipe-"));
  const nodeRequire = createRequire(import.meta.url);
  const handlers = {};
  const electron = { app: { getPath: () => profile, on: () => {}, once: () => {} }, ipcMain: { handle: (ch, fn) => { handlers[ch] = fn; } } };
  const msb = { require: (m) => (m === "electron" ? electron : nodeRequire(m)),
    process: { platform: "linux", env: {}, pid: process.pid }, console: { log() {}, warn() {}, error() {} }, setTimeout, clearTimeout, Buffer, URL };
  msb.globalThis = msb;
  msb.__cdbDiag = () => {};
  const mctx = vm.createContext(msb);
  vm.runInContext(readFileSync(join(ROOT, "js/sender_guard.js"), "utf8"), mctx);
  vm.runInContext(readFileSync(join(ROOT, "js/extra_settings_main.js"), "utf8"), mctx);
  const ev = { sender: { getURL: () => "https://claude.ai/settings", isDestroyed: () => false }, senderFrame: { parent: null } };
  let bridge = null;
  const bsb = { console, require: () => ({ contextBridge: { exposeInMainWorld: (n, a) => { bridge = a; } },
    ipcRenderer: { invoke: (ch, ...args) => (handlers[ch] ? Promise.resolve(handlers[ch](ev, ...args)) : Promise.resolve({ ok: false, error: "no handler " + ch })) } }) };
  vm.runInNewContext(readFileSync(join(ROOT, "js/extra_settings_bridge.js"), "utf8"), vm.createContext(bsb));
  // The preamble, on an X11 session: it reads the switch and spawns nothing of ours.
  async function preambleSetting() {
    const noChild = () => { throw new Error("no spawn in this test"); };
    const sb = { setTimeout, clearTimeout, Buffer };
    sb.globalThis = sb;
    sb.__cdbDiag = () => {};
    const req = (m) => (m === "electron" ? electron : m === "child_process" ? { spawn: noChild, execFile: noChild } : nodeRequire(m));
    const fn = vm.runInContext("(async function (require, process) {" + readFileSync(join(ROOT, "js/cu_mode_preamble.js"), "utf8") + "\n})", vm.createContext(sb));
    await fn(req, { platform: "linux", env: { XDG_SESSION_TYPE: "x11" }, resourcesPath: join(profile, "no-resources") });
    return sb.__cdbCuWlroots && sb.__cdbCuWlroots.setting;
  }
  const json = join(profile, "claude-desktop-extra.json");
  const file = () => { try { return JSON.parse(readFileSync(json, "utf8")); } catch (e) { return {}; } };
  check(!!bridge && typeof bridge.cuWlrSet === "function" && typeof bridge.cuWlrRead === "function", "the bridge has cuWlrRead and cuWlrSet");
  if (bridge && bridge.cuWlrSet) {
    check((await preambleSetting()) === false, "no key: the preamble reads off");
    let r = await bridge.cuWlrSet(sent[0]);
    check(r.ok === true && file().computerUseWlrootsProbe === true, "true written: " + JSON.stringify(r));
    check((await preambleSetting()) === true, "  the preamble reads it as on");
    check((await bridge.cuWlrRead()).enabled === true, "  and the page reads it back as on");
    r = await bridge.cuWlrSet(sent[1]);
    check(r.ok === true && !("computerUseWlrootsProbe" in file()), "false drops the key: " + JSON.stringify(file()));
    check((await preambleSetting()) === false, "  the preamble reads it as off");
    // The .jsonc wins and locks, read like the preamble reads it.
    for (const [text, want] of [['// mine\n{ "computerUseWlrootsProbe": true, }', true], ['{ "computerUseWlrootsProbe": false }', false],
      ['{ "computerUseWlrootsProbe": "true" }', false], ['{ "computerUseWlrootsProbe": tru', false]]) {
      writeFileSync(join(profile, "claude-desktop-extra.jsonc"), text);
      writeFileSync(json, JSON.stringify({ computerUseWlrootsProbe: !want }));
      const rd = await bridge.cuWlrRead(), set = await bridge.cuWlrSet(!want), pre = await preambleSetting();
      check(rd.lockedByJsonc === true && rd.enabled === want && pre === want && set.ok === false && set.lockedByJsonc === true,
        ".jsonc " + JSON.stringify(text) + " locks the row at " + want + ", as the preamble reads it: " + JSON.stringify({ rd: rd.enabled, pre }));
    }
  }
  rmSync(profile, { recursive: true, force: true });
  let n = 0;
  for (const line of out) {
    if (line.startsWith("PASS")) { pass++; n++; } else { fail++; console.error("[wlroots-pipeline] " + line); }
  }
  console.log(`[wlroots-pipeline] ${n}/${out.length} assertions passed`);
}

// --- source assertion: no nav metrics in our stylesheet --------------------
// The whole point of cloning is that upstream styles our nav. A font-size or a
// padding on our cloned header, list or rows would silently undo it, so the CSS
// is checked here rather than trusted.
{
  const banned = /(font-size|padding|line-height|font-weight|letter-spacing|text-transform)\s*:/;
  const rules = PAGE_CSS.replace(/\/\*[\s\S]*?\*\//g, "").split("}");
  const offenders = [];
  for (const rule of rules) {
    const i = rule.indexOf("{");
    if (i < 0) continue;
    const sel = rule.slice(0, i).trim();
    const body = rule.slice(i + 1);
    if (!/\.cdbx-(item|navgroup|navhdr|navlist)\b/.test(sel)) continue;
    if (/cdbx-navgroup-fb|cdbx-sel-fb/.test(sel)) continue; // fallback-only, ours by design
    const hit = body.match(banned);
    if (hit) offenders.push(`${sel} sets ${hit[1]}`);
  }
  if (offenders.length) {
    for (const o of offenders) console.error(`[css] our stylesheet overrides upstream nav metrics: ${o}`);
    fail += offenders.length;
  } else {
    console.log("[css] 1/1 assertions passed (no nav metrics set by our stylesheet)");
    pass++;
  }
}

if (KEEP) console.log(`fixtures kept in ${dir}`);
else rmSync(dir, { recursive: true, force: true });

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
