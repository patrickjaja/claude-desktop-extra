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
// The rules a theme of ours puts on every input and dialog, as the engine writes them.
const THEME_CSS = readFileSync(join(ROOT, "patches/core/add_feature_custom_themes.nim"), "utf8").split("\n")
  .map((l) => (/^\+"((?:input:not|\[type=text\]:focus|::placeholder|\[role=dialog\]).*)";?$/.exec(l) || [])[1]).filter(Boolean).join("\n");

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

// Upstream's tab layout (live capture v20.3155.2, a window of about 700 to 760 px):
// the whole dialog body scrolls, the page is below the tabs, and the search box in
// front of the tabs is a neighbour of the nav that is easily taken for the page.
const FIXTURE_TABS = `
<div role="dialog" tabindex="-1" data-cds="Dialog" class="dialog dialog-tabs" aria-labelledby="ttl">
  <div class="tabs-body">
    <div class="tabs-band"><h2 id="ttl">Settings</h2><button type="button" id="close-btn">close</button></div>
    <div class="shrink-0">
      <div id="searchwrap" class="tabs-search"><input type="text" data-settings-search="" role="combobox" placeholder="Search" aria-label="Search settings"></div>
      <div><div role="group" class="tabs-scroller"><div role="tablist" id="navbox" class="flex">${
        ["account", "usage", "general", "your-claude", "claude-code", "desktop-app"].map((k) =>
          `<button type="button" role="tab" id="row-${k}" data-testid="${k}-settings" tabindex="${k === "desktop-app" ? 0 : -1}" aria-selected="${k === "desktop-app"}"${k === "desktop-app" ? ' data-active=""' : ""} class="tab">${k === "desktop-app" ? "Desktop app" : k === "general" ? "Appearance" : k}</button>`).join("")
      }</div></div></div>
    </div>
    <div class="contents"><span style="display: none"></span>
      <div id="pane" data-perf-region="settings_panel" class="tabs-pane"><div class="contents"><div>upstream settings sections</div></div></div>
    </div>
  </div>
</div>`;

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
var TOOLTIPS = { Community: "Community: extra features from this package", "Cowork (Linux)": "Cowork on Linux", "Computer Use": "Computer Use on Linux", Models: "Models from other providers", Anthropic: "Anthropic's own feature flags" };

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
  return Array.from(document.querySelectorAll(".cdbx-panel .cdbx-sect")).filter(function (n) {
    return !n.hidden && n.querySelector(".cdbx-card");
  }).map(function (n) {
    return {
      label: n.querySelector(".cdbx-sec-t").textContent,
      count: n.querySelector(".cdbx-sec-n").textContent,
      cards: Array.from(n.querySelectorAll(".cdbx-cardname")).map(function (c) { return c.textContent; })
    };
  });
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

// --- the page frame: helpers every converted page uses -----------------------

function words(text) { return (String(text).match(/\S*[A-Za-z0-9]\S*/g) || []).length; }

// Words a reader sees with every Details closed: folded text, hidden nodes,
// menu options that are not chosen and screen-reader-only text do not count.
// skip: a selector to leave out, e.g. ".cdbx-cardname".
function visibleWords(root, skip) {
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let n = 0;
  while (walk.nextNode()) {
    const t = walk.currentNode, p = t.parentElement;
    if (p.closest("[hidden],.cdbx-vh,.cdbx-hide,script,style") || (skip && p.closest(skip))) continue;
    const o = p.closest("option");
    if (o && !o.selected) continue;
    let shown = true;
    for (let d = p.closest("details"); d && shown; d = d.parentElement.closest("details")) {
      const s = p.closest("summary");
      if (!d.open && !(s && s.parentElement === d)) shown = false;
    }
    if (shown) n += words(t.data);
  }
  return n;
}

// The text rules of every frame page: each sentence and the lead 25 words at most,
// each caution 15. max: the page's budget of always visible words, or null.
function textBudget(panel, what, max, skip) {
  const long = [];
  panel.querySelectorAll(".cdbx-lead, .cdbx-one, .cdbx-caution").forEach(function (n) {
    const c = n.cloneNode(true);
    c.querySelectorAll(".cdbx-more").forEach(function (m) { m.remove(); });
    const limit = n.classList.contains("cdbx-caution") ? 15 : 25;
    if (words(c.textContent) > limit) long.push(words(c.textContent) + ">" + limit + ": " + c.textContent);
  });
  ok(!long.length, what + ": no sentence over 25 words, no caution over 15: " + (long.join(" | ") || "none"));
  const n = visibleWords(panel, skip);
  if (max !== null) ok(n <= max, what + ": " + n + " always visible words, at most " + max);
  return n;
}

// Header, lead, search and footer of a frame page, right after its nav item was
// clicked. lines: the footer as "label=path below the profile", in order.
// opts.noFocus: the page was opened at a row or section.
async function frameContract(label, lines, opts) {
  const o = opts || {}, panel = document.querySelector(".cdbx-panel");
  ok(!!panel && panel.classList.contains("cdbx-frame"), label + ": the page is on the frame");
  if (!panel || !panel.classList.contains("cdbx-frame")) return null;
  const h1 = panel.querySelector(".cdbx-head h1");
  ok(!!h1 && h1.textContent === label && panel.querySelectorAll("h1").length === 1, label + ": the heading is the nav label: " + (h1 && h1.textContent));
  const search = panel.querySelector(".cdbx-search");
  ok(!!search && search.placeholder === "Search " + label && search.getAttribute("aria-label") === "Search " + label, label + ": the search box names the page");
  if (!o.noFocus) ok(document.activeElement === search, label + ": and has the focus when the page opens");
  ok(panel.lastElementChild.classList.contains("cdbx-scroll") && panel.lastElementChild.lastElementChild.classList.contains("cdbx-foot"), label + ": the footer is the end of the page");
  if (lines) ok(footLines(panel).join(" | ") === lines.join(" | "), label + ": footer lines: " + footLines(panel).join(" | "));
  return panel;
}
function footLines(panel) {
  return Array.from(panel.querySelectorAll(".cdbx-file")).map(function (f) {
    return f.querySelector(".cdbx-file-l").textContent + "=" + f.querySelector("code").textContent.replace(/^.*Claude[\/\\]/, "");
  });
}
function btn(root, text) {
  return Array.from(root.querySelectorAll("button")).find(function (b) { return b.textContent === text; }) || null;
}
// Space on a focused switch whose write is slow: the focus stays on it, a second
// press does nothing. get() finds the switch, also after its row was drawn again.
async function keepsFocus(label, get, name, writes) {
  const real = window.cdbExtra[name];
  let n = 0;
  window.cdbExtra[name] = function () { const a = arguments; n++; return sleep(60).then(function () { return real.apply(window.cdbExtra, a); }); };
  const sw = get(), was = sw.getAttribute("aria-checked"), look = getComputedStyle(sw).opacity;
  const taken = function (key, repeat) { return !sw.dispatchEvent(new KeyboardEvent("keydown", { key: key, repeat: repeat, bubbles: true, cancelable: true })); };
  sw.focus();
  ok(taken("Enter", true) && taken(" ", true) && !taken("Enter", false) && !taken(" ", false) && !taken("Tab", true), label + ": a held key counts once");
  sw.click();
  await sleep(30);
  ok(getComputedStyle(sw).opacity < look && getComputedStyle(sw).cursor === "progress" && sw.tabIndex === 0, label + ": a busy switch looks busy and can be reached: " + getComputedStyle(sw).opacity + " / " + look);
  const during = document.activeElement === sw && !sw.disabled && sw.getAttribute("aria-busy") === "true";
  sw.click();
  await sleep(240);
  window.cdbExtra[name] = real;
  const now = get();
  ok(during && document.activeElement === now && !now.disabled && !now.hasAttribute("aria-busy") && now.getAttribute("aria-checked") !== was && n === (writes || 1),
     label + ": the focus stays on the switch while it saves and after it, one write: " + [during, document.activeElement && document.activeElement.className, now.disabled, n].join());
}
// A frame row by its title, and what it says.
function rowOf(panel, title) {
  return Array.from(panel.querySelectorAll(".cdbx-row")).find(function (r) {
    const t = r.querySelector(".cdbx-title-t");
    return !!t && t.textContent === title;
  }) || null;
}
// A flag's row on the Anthropic page: the override list, else found by search.
async function flagRow(panel, id) {
  if (!rowOf(panel, id)) await type(id);
  return rowOf(panel, id);
}
function rowState(row) { return row.querySelector(".cdbx-st").textContent; }
function sect(panel, id) { return panel.querySelector('.cdbx-sect[data-cdbx-section="' + id + '"]'); }
function shownRows(panel) {
  return Array.from(panel.querySelectorAll(".cdbx-row")).filter(function (r) { return r.getClientRects().length > 0; })
    .map(function (r) { return r.querySelector(".cdbx-title-t").textContent; });
}
function noticeText(panel, key) {
  const n = panel.querySelector('[data-cdbx-notice="' + key + '"]');
  return n ? n.textContent : "";
}
// Everything a user can work must be a native control: Tab reaches it, Enter or
// Space works it without a handler of ours.
function keyboardContract(panel, what) {
  // The key pills of Custom Shortcuts record keys, which a button cannot: a
  // role=button in the tab order, or one marked disabled.
  const pill = function (n) { return n.hasAttribute("data-keyboard-shortcut-input") && (n.tabIndex === 0 || n.getAttribute("aria-disabled") === "true"); };
  const own = Array.from(panel.querySelectorAll("[role=button],[role=switch],[role=checkbox],[onclick]")).filter(function (n) { return n.tagName !== "BUTTON" && !pill(n); });
  const lost = Array.from(panel.querySelectorAll("button,select,input,textarea,summary,a")).filter(function (n) { return n.tabIndex !== 0 && !n.disabled; });
  ok(!own.length && !lost.length, what + ": only native controls, all in the tab order: " + (own.concat(lost).map(function (n) { return n.outerHTML.slice(0, 80); }).join(" | ") || "yes"));
}
// Puts the fixture's own reset calls back after fakeReset().
function realReset() {
  window.cdbExtra.resetPreview = window.__resetStubs[0];
  window.cdbExtra.resetApply = window.__resetStubs[1];
}
// The row titles every page with a reset draws, for the registry check in Node.
async function rowTitles(items) {
  window.__rowTitles = {};
  const kinds = { themes: 0, features: 1, cu: 3, models: 4, shortcuts: 5, flags: 6 };
  for (const kind of Object.keys(kinds)) {
    document.getElementById("row-account").click();
    await sleep(20);
    items[kinds[kind]].click();
    await sleep(200);
    window.__rowTitles[kind] = Array.from(document.querySelectorAll(".cdbx-panel .cdbx-title-t")).map(function (n) { return n.textContent; });
  }
}
// Every control has a name for a screen reader: aria-label, aria-labelledby, a label
// around or for it, or a button's own text.
function namesContract(root, what) {
  const text = function (n) { return n ? n.textContent.trim() : ""; };
  const none = Array.from(root.querySelectorAll("input,select,textarea,button,[role=switch]")).filter(function (n) {
    const by = (n.getAttribute("aria-labelledby") || "").split(/\s+/).filter(Boolean).map(function (id) { return text(document.getElementById(id)); }).join("");
    return !((n.getAttribute("aria-label") || "").trim() || by || (n.tagName === "BUTTON" ? text(n) : Array.from(n.labels || []).map(text).join("")));
  });
  ok(!none.length, what + ": every control has an accessible name: " + (none.map(function (n) { return n.outerHTML.slice(0, 90); }).join(" | ") || "yes"));
}
// Answers the two reset calls. apply: the answer, or a function (may answer a promise).
function fakeReset(preview, apply) {
  window.__resetCalls = [];
  window.cdbExtra.resetPreview = function (kind) {
    window.__resetCalls.push("preview:" + kind);
    return Promise.resolve(Object.assign({ ok: true, kind: kind, token: "t1", entries: [{ label: "X" }], nothing: false }, preview));
  };
  window.cdbExtra.resetApply = function (kind, token) {
    window.__resetCalls.push("apply:" + kind + ":" + token);
    return Promise.resolve(typeof apply === "function" ? apply() : apply);
  };
}

// Community: only our own switches, on the page frame. All apply live except the
// rows tagged Restart, which the frame's header button and restart notice serve.
async function featuresPanel(featuresItem) {
  const open = async function (ms) {
    featuresItem.click();
    await sleep(ms || 80);
    return document.querySelector(".cdbx-panel");
  };
  const SW = {
    wc: "open the main window frameless, without window-control buttons or a shadow",
    nt: "use the system window frame instead of this app's integrated titlebar",
    wt: "make the main window transparent",
    tl: "load large Code sessions in full",
    na: "allow non-Anthropic models from a third-party gateway in the model list",
    qo: "open files with Ctrl+P from a quick-open box over the Files panel",
    pick: "open the theme gallery with Ctrl+Shift+T",
    cm: "list custom Anthropic-compatible models in the Code model picker",
    cs: "enable custom keyboard shortcuts",
    ss: "use a native dialog with Allow always for starting other sessions",
    af: "Auto-fix notices: ready to merge, comments after merge"
  };
  const sw = function (p, key) { return p.querySelector('.cdbx-switch[aria-label="' + SW[key].replace(/"/g, "") + '"]') ||
    p.querySelector(".cdbx-switch[aria-label='" + SW[key] + "']"); };
  const rowBy = function (p, key) { const s = sw(p, key); return s && s.closest(".cdbx-row"); };
  const st = function (p, title) { return rowState(rowOf(p, title)); };
  const owed = function (p, title) { return noticeText(p, "restart").indexOf(title) >= 0; };
  const headRestart = function (p) { return p.querySelector(".cdbx-head .cdbx-btn-main"); };
  const toastText = function () { const t = document.querySelector(".cdbx-toast"); return t ? t.textContent : ""; };

  let panel = await open(80);
  panel = await frameContract("Community", ["Saved by this page=claude-desktop-extra.json", "Your own overrides=claude-desktop-extra.jsonc"]);
  if (!panel) return;
  await sleep(80);
  ok(panel.querySelector(".cdbx-lead").textContent ===
     "Extra features from this package; everything is optional and changes at once unless a row says Restart.", "the lead sentence");
  ok(!!panel.querySelector(".cdbx-about") && /read once when Claude starts/.test(panel.querySelector(".cdbx-about").textContent), "About this page says what Restart means");
  ok(!noticeText(panel, "restart") && headRestart(panel).hidden, "no restart notice and no Restart now while nothing is owed");
  ok(!!btn(panel, "Reset this page") && !!btn(panel, "Reset all Extra settings"), "both reset buttons are in the footer");
  // The spec's budget is 550. The approved texts alone are more (copy.md counts 628
  // for this page), so this pins the page as built until the budget is decided.
  // Issue #351 added Read replies aloud, Export a chat and Instruction presets with
  // its Edit presets button, and the Chat headline: 699 measured (update to 20.10192.0 included).
  textBudget(panel, "Community", 720);
  keyboardContract(panel, "Community");
  ok(!panel.querySelector(".cdbx-id, .cdbx-note, .cdbx-pathrow, .cdbx-restart, .cdbx-group"), "no pre-frame markup is left");

  // --- order, pinned: five sections and every row title in place
  const secTitles = function (p) {
    return Array.from(p.querySelectorAll(".cdbx-sect")).filter(function (n) { return !n.hidden; })
      .map(function (n) { return n.querySelector(".cdbx-sec-t").textContent; });
  };
  const titlesIn = function (p, id) {
    return Array.from(sect(p, id).querySelectorAll(".cdbx-title-t")).map(function (n) { return n.textContent; });
  };
  ok(secTitles(panel).join("|") === "Chat|Code|App and window|Models and 3P|Computer Use", "five sections in order: " + secTitles(panel).join("|"));
  ok(titlesIn(panel, "chat").join("|") === "Read replies aloud|Export a chat|Instruction presets|Frosted message input|Frost only the input field|GitHub alert callouts|Alert icons",
     "Chat rows in order: " + titlesIn(panel, "chat").join("|"));
  ok(titlesIn(panel, "code").join("|") === "Sessions in the sidebar|System info in the side panel|Temperature unit|Model favorites|Files quick open|Load large sessions in full|Code session instructions|Native dialog with 'Allow always' for starting other sessions|Jira issue tracker|Trusted Auto-fix PR authors|Auto-fix notices: ready to merge, comments after merge|Auto-archive delay after a PR merges or closes",
     "Code rows in order: " + titlesIn(panel, "code").join("|"));
  const subs = panel.querySelectorAll(".cdbx-subh");
  ok(subs.length === 1 && subs[0].textContent === "Pull requests" && sect(panel, "code").contains(subs[0]) &&
     subs[0].previousElementSibling.querySelector(".cdbx-title-t").textContent === "Jira issue tracker" &&
     subs[0].nextElementSibling.querySelector(".cdbx-title-t").textContent === "Trusted Auto-fix PR authors",
     "Pull requests is the one subheading, between Jira and Trusted authors");
  // The harness bridge has no tray or developer-tools halves, so those two rows are skipped here.
  const appOrder = ["Hide window controls", "Native titlebar", "Transparent window", "Always use the white tray icon", "Theme picker", "Custom shortcuts", "Developer tools"];
  ok(titlesIn(panel, "app").join("|") === appOrder.filter(function (t) { return titlesIn(panel, "app").indexOf(t) >= 0; }).join("|") &&
     titlesIn(panel, "app").length >= 4, "App and window rows in order: " + titlesIn(panel, "app").join("|"));
  ok(titlesIn(panel, "models").join("|") === "Custom models|Allow non-Anthropic models", "Models and 3P rows: " + titlesIn(panel, "models").join("|"));
  ok(titlesIn(panel, "computer-use").join("|") === "Escape stops Computer Use" &&
     Array.from(panel.querySelectorAll(".cdbx-title-t")).filter(function (n) { return /Computer Use/.test(n.textContent); }).length === 1,
     "the one Computer Use row here is the Escape switch");

  // --- tags, cautions and the approved sentences
  const tagsOf = function (title) { return Array.from(rowOf(panel, title).querySelectorAll(".cdbx-tag")).map(function (t) { return t.textContent; }).join(","); };
  const restartTagged = Array.from(panel.querySelectorAll(".cdbx-row")).filter(function (r) {
    return Array.from(r.querySelectorAll(".cdbx-tag")).some(function (t) { return t.textContent === "Restart"; });
  }).map(function (r) { return r.querySelector(".cdbx-title-t").textContent; });
  ok(restartTagged.join("|") === "Load large sessions in full|Hide window controls|Native titlebar|Transparent window|Allow non-Anthropic models",
     "exactly the start-up rows carry Restart: " + restartTagged.join("|"));
  ok(tagsOf("Allow non-Anthropic models") === "Restart,3P mode only" && tagsOf("Frost only the input field") === "Needs Frosted message input" &&
     tagsOf("Alert icons") === "Needs GitHub alert callouts", "the dependency tags");
  const one = function (title) { const c = rowOf(panel, title).querySelector(".cdbx-one").cloneNode(true); c.querySelectorAll(".cdbx-more").forEach(function (m) { m.remove(); }); return c.textContent; };
  ok(one("Sessions in the sidebar") === "Adds a Sessions row to the sidebar that opens the full list, archived sessions included." &&
     one("Theme picker") === "Press Ctrl+Shift+T to choose a theme from a gallery you can search." &&
     one("Escape stops Computer Use") === "Press Escape anywhere to stop Claude while it uses the computer.", "rows show one approved sentence");
  const caution = function (title) { const c = rowOf(panel, title).querySelector(".cdbx-caution"); if (c.hidden) return ""; const n = c.cloneNode(true); n.querySelectorAll(".cdbx-more").forEach(function (m) { m.remove(); }); return n.textContent; };
  ok(caution("Native dialog with 'Allow always' for starting other sessions") === "Switching this off forgets every remembered approval.", "caution: switching the dialog off forgets the approvals");
  ok(caution("Theme picker") === "Takes Ctrl+Shift+T from Anthropic's Reopen Closed Session.", "caution: the picker takes Ctrl+Shift+T");
  ok(Array.from(panel.querySelectorAll(".cdbx-caution")).filter(function (n) { return !n.hidden; }).length === 3 && caution("Read replies aloud") === "Each reply counts against Anthropic's Read aloud limit.", "caution: reading aloud counts against the limit; no other row has one");
  const det = function (title) { const r = rowOf(panel, title); return r ? r.querySelector(".cdbx-foldbody").textContent : ""; };
  ok(Array.from(panel.querySelectorAll(".cdbx-row")).every(function (r) { return !!r.querySelector("details.cdbx-rowfold"); }), "every row has its Details");
  ok(/Claude reports and then waits for you; it never merges/.test(det("Auto-fix notices: ready to merge, comments after merge")) &&
     /costs one GitHub read/.test(det("Auto-fix notices: ready to merge, comments after merge")) &&
     /uses one model turn/.test(one("Auto-fix notices: ready to merge, comments after merge")), "Auto-fix notices keep their cost and the never-merges statement");
  ok(/developer mode off, it stays off/.test(det("Developer tools") || "") || !rowOf(panel, "Developer tools"), "developer tools keep the organization statement");
  ok(/While Claude is working, Escape only stops Computer Use/.test(det("Escape stops Computer Use")) &&
     /seat \* keyboard_grouping none/.test(det("Escape stops Computer Use")) && /GNOME and other desktops/.test(det("Escape stops Computer Use")),
     "Escape Details say what each desktop does");
  ok(st(panel, "Sessions in the sidebar") === "Off" && st(panel, "Theme picker") === "On", "states read On or Off");
  ok(!panel.textContent.includes("\u2014"), "no em-dash on the page");

  // --- reset from the footer goes to the main process with this page's kind
  fakeReset({ nothing: true }, { ok: true });
  btn(panel, "Reset this page").click();
  await sleep(60);
  ok(window.__resetCalls.join(",") === "preview:features" && /Nothing to reset/.test(panel.querySelector(".cdbx-foot").textContent), "Reset this page previews 'features': " + window.__resetCalls.join(","));
  realReset();
  panel = await open();

  // --- the plain switch mechanics
  const qo = sw(panel, "qo");
  ok(!!qo, "renders the Files quick open switch");
  if (qo) {
    ok(qo.getAttribute("aria-checked") === "false" && !qo.disabled, "off by default, not locked");
    qo.click();
    await sleep(60);
    ok(window.__quickOpenCalls.length === 1 && window.__quickOpenCalls[0] === true, "clicking it calls quickOpenSet(true) exactly once: " + JSON.stringify(window.__quickOpenCalls));
    ok(qo.getAttribute("aria-checked") === "true" && st(panel, "Files quick open") === "On", "the switch and the state reflect the write");
    await keepsFocus("Community", function () { return sw(panel, "qo"); }, "quickOpenSet");
    window.__quickOpenCalls.length = 1;
    ok(/reaches the file index after a restart/.test(det("Files quick open")), "Details keep the restart note for the search half");
  }

  // --- Custom models: a duplicate switch, with a link to its own page
  const cm = sw(panel, "cm");
  ok(!!cm, "renders the Custom models switch");
  if (cm) {
    const LINK = "Settings > Extra > Models";
    ok(cm.getAttribute("aria-checked") === "false" && st(panel, "Custom models") === "Off - 2 models, 1 provider configured, not in use", "off in the fixture, state counts the models: " + st(panel, "Custom models"));
    cm.click();
    await sleep(60);
    ok(window.__customModelsCalls.length === 1 && window.__customModelsCalls[0] === true, "clicking it calls customModelsSet(true) once: " + JSON.stringify(window.__customModelsCalls));
    ok(st(panel, "Custom models") === "On - 2 models, 1 provider", "the state follows the flip: " + st(panel, "Custom models"));
    const cur0 = function (it) { return it.getAttribute("aria-current") === "page" || !!it.querySelector('[aria-current="page"]'); };
    const links = function (n) { return Array.from(n.querySelectorAll(".cdbx-link")); };
    const noteLinks = links(rowOf(panel, "Custom models"));
    ok(noteLinks.length === 1 && noteLinks[0].textContent === LINK && noteLinks[0].closest(".cdbx-foldbody") && noteLinks[0].tabIndex >= 0,
       "Details carry one focusable link to the Models page");
    await type("endpoint");
    ok(shownRows(panel).indexOf("Custom models") >= 0, "the search finds it by a keyword");
    await type("");
    for (const [routing, want] of [
      [{ ok: false, reason: "another gateway is configured: ANTHROPIC_BASE_URL points to https://llm.corp.example" },
        "On - 2 models, 1 provider, not listed right now (another gateway is configured: ANTHROPIC_BASE_URL points to https://llm.corp.example)"],
      [{ ok: false, starting: true, reason: "the local forwarder is starting" }, "On - 2 models, 1 provider, listed once the local forwarder has started"],
      [{ ok: true, reason: "" }, "On - 2 models, 1 provider"]]) {
      window.__customModelsState = { ok: true, enabled: true, configured: true, lockedByJsonc: false, source: "json", surfaces: ["code"], models: 2,
        providers: [{ id: "deepseek", models: 2, keyOk: true }], routing };
      const p = await open(80);
      ok(st(p, "Custom models") === want, "routing " + JSON.stringify(routing) + ": " + st(p, "Custom models"));
    }
    window.__customModelsState = { ok: true, enabled: true, configured: true, lockedByJsonc: false, source: "json", surfaces: ["code"], models: 1,
      providers: [{ id: "deepseek", models: 1, keyOk: false }], routing: { ok: true } };
    let p = await open(80);
    ok(st(p, "Custom models") === "On - 1 model, 1 provider (no API key for deepseek)", "a missing key is named: " + st(p, "Custom models"));
    window.__customModelsState = { ok: true, enabled: false, configured: false, lockedByJsonc: false, source: "default", surfaces: ["code"], models: 0, providers: [] };
    window.__cmConfig = { ok: true, enabled: false, configured: false, lockedByJsonc: false, source: "default",
      surfaces: ["code"], models: 0, providers: [], paths: {} };
    p = await open(80);
    ok(st(p, "Custom models") === "Off - no model yet", "nothing configured: " + st(p, "Custom models"));
    const modelsItemEl = ourItems()[4];
    ok(cur0(ourItems()[1]) && !cur0(modelsItemEl), "before: the Community item holds aria-current=page");
    const cmBefore = sw(p, "cm").getAttribute("aria-checked"), callsBefore = (window.__customModelsCalls || []).length;
    const link = links(rowOf(p, "Custom models"))[0];
    link.dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true }));
    await sleep(100);
    ok(document.querySelector(".cdbx-panel h1").textContent === "Community" && (window.__customModelsCalls || []).length === callsBefore,
       "Space keydown on the link opens nothing and flips nothing");
    link.click();
    await sleep(150);
    let np = document.querySelector(".cdbx-panel");
    ok(!!np && np.querySelector(".cdbx-h1").textContent === "Models", "clicking the link opens the Models panel");
    ok(cur0(modelsItemEl) && !cur0(ourItems()[1]), "and aria-current moved to the Models item");
    ok(cmBefore === "false" && window.__customModelsCalls.length === callsBefore, "clicking the link did not flip the switch");
    p = await open(80);
    links(rowOf(p, "Custom models"))[0].dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    await sleep(150);
    ok(document.querySelector(".cdbx-panel .cdbx-h1").textContent === "Models", "Enter on the link opens the Models panel too");
    ok(window.__customModelsCalls.length === callsBefore, "and Enter did not call customModelsSet either");
    window.__customModelsState = null;
  }
  panel = await open();

  // --- editors
  const editorOf = function (title) {
    const row = rowOf(panel, title);
    const edit = row.querySelector('button[aria-label="Edit: ' + title + '"]');
    return { row: row, edit: edit, box: row.querySelector(".cdbx-editor"), said: row.querySelector(".cdbx-editor [role=status]") };
  };
  const instr = panel.querySelector("#cdbx-code-instructions");
  ok(!!instr, "renders the Code session instructions editor");
  if (instr) {
    const e = editorOf("Code session instructions");
    ok(!!e.edit && e.box.hidden === true && e.edit.getAttribute("aria-expanded") === "false", "the editor starts folded behind Edit");
    ok(rowState(e.row) === "Off", "and the row says it is off: " + rowState(e.row));
    e.edit.click();
    ok(e.box.hidden === false && e.edit.getAttribute("aria-expanded") === "true" && e.edit.textContent === "Hide", "Edit opens it");
    ok(instr.value === "" && instr.maxLength === 50000 && instr.labels.length === 1, "empty by default, 50000 limit from the read, labelled");
    ok(/Empty means sessions stay as Anthropic ships them/.test(det("Code session instructions")), "Details say empty equals upstream");
    const save = btn(e.row, "Save instructions");
    instr.value = "Answer in Portuguese.";
    save.click(); save.click();
    await sleep(60);
    ok(window.__instrCalls.length === 1 && window.__instrCalls[0] === "Answer in Portuguese.", "save sends the text once");
    ok(rowState(e.row) === "On - 21 characters" && !owed(panel, "Code session instructions"), "saved state, no restart: " + rowState(e.row));
    instr.value = "bad"; save.click(); await sleep(60);
    ok(/Could not save the instructions/.test(e.said.textContent) && instr.value === "bad" && !save.disabled && !instr.disabled, "a failed save keeps the draft for retry");
    instr.value = ""; save.click(); await sleep(60);
    ok(window.__instrCalls[2] === "" && rowState(e.row) === "Off", "clearing turns it off");
    e.edit.click();
    ok(e.box.hidden === true && e.edit.getAttribute("aria-expanded") === "false", "Hide folds it again");
  }
  const author = panel.querySelector("#cdbx-autofix-authors");
  ok(!!author, "renders the trusted-author editor");
  if (author) {
    const e = editorOf("Trusted Auto-fix PR authors");
    ok(!!e.edit && e.box.hidden === true, "the editor starts folded behind Edit");
    ok(rowState(e.row) === "None" && author.value === "" && author.labels.length === 1, "the list defaults empty, labelled: " + rowState(e.row));
    ok(/only the GitHub user signed in to gh counts/.test(det("Trusted Auto-fix PR authors")) && /does not switch Auto-fix on/.test(det("Trusted Auto-fix PR authors")), "Details explain the scope");
    e.edit.click();
    const save = btn(e.row, "Save trusted authors");
    author.value = "github.com/my-app[bot]\nghe.example/human";
    save.click(); save.click();
    await sleep(60);
    ok(window.__authorCalls.length === 1 && window.__authorCalls[0].join(" ") === "github.com/my-app[bot] ghe.example/human", "the save sends the identities once");
    ok(rowState(e.row) === "2 authors" && !owed(panel, "Trusted Auto-fix PR authors"), "state reports the list size: " + rowState(e.row));
    author.value = ""; save.click(); await sleep(60);
    ok(window.__authorCalls[1].length === 0 && rowState(e.row) === "None", "an empty save revokes them");
    author.value = "invalid"; save.click(); await sleep(60);
    ok(/Could not save trusted authors/.test(e.said.textContent) && author.value === "invalid" && !save.disabled, "a failed save keeps the draft");
    author.value = "";
  }

  // --- Load large sessions: start-up row
  const tl = sw(panel, "tl");
  ok(!!tl, "renders the Load large sessions in full switch");
  if (tl) {
    const T = "Load large sessions in full";
    ok(tl.getAttribute("aria-checked") === "false" && !tl.disabled && st(panel, T) === "Off", "off by default, not locked: " + st(panel, T));
    ok(!/256|192/.test(one(T)) && /256 MiB/.test(det(T)) && /Off keeps Anthropic's limits/.test(det(T)), "sizes and the off promise are in Details");
    ok(!rowOf(panel, T).querySelector("input"), "no number field: the numbers stay in the file");
    tl.click();
    await sleep(60);
    ok((window.__tlCalls || []).length === 1 && window.__tlCalls[0] === true, "clicking calls transcriptLimitsSet(true) once: " + JSON.stringify(window.__tlCalls));
    ok(st(panel, T) === "On after a restart", "switching on while the app runs off says a restart is owed: " + st(panel, T));
    ok(owed(panel, T) && !headRestart(panel).hidden, "the restart notice and the header's Restart now");
    ok(toastText() === "Large sessions on - restart Claude Desktop to apply", "the toast asks for a restart: " + toastText());
    tl.click();
    await sleep(60);
    ok(st(panel, T) === "Off" && !owed(panel, T) && headRestart(panel).hidden, "switching back owes nothing: " + st(panel, T));
    ok(toastText() === "Large sessions off - no restart needed", "and the toast says so: " + toastText());
  }

  // --- Auto-fix notices
  const af = sw(panel, "af");
  ok(!!af, "renders the Auto-fix notices switch");
  if (af) {
    ok(af.getAttribute("aria-checked") === "false" && !af.disabled, "off by default, not locked");
    af.click();
    await sleep(60);
    ok((window.__afmrCalls || []).length === 1 && window.__afmrCalls[0] === true && af.getAttribute("aria-checked") === "true", "clicking calls autoFixMergeReadySet(true) once");
    af.click();
    await sleep(60);
    ok(af.getAttribute("aria-checked") === "false", "and flips back");
  }

  // --- Auto-archive delay
  {
    const preset = panel.querySelector("#cdbx-archive-grace-preset");
    const custom = panel.querySelector("#cdbx-archive-grace-custom");
    ok(!!preset && !!custom, "the archive delay has a preset and a custom field");
    if (preset && custom) {
      const row = preset.closest(".cdbx-row");
      const save = row.querySelector('button[aria-label="Save archive delay"]');
      const said = function () { return Array.from(row.querySelectorAll("p[role=status]")).map(function (n) { return n.textContent; }).join(""); };
      ok(preset.value === "0" && custom.closest("[hidden]"), "defaults to immediate, custom folded");
      ok(preset.getAttribute("aria-label") === "Delay after merged or closed PR confirmation" && custom.labels.length === 1, "both fields are labelled");
      ok(Array.from(preset.options).map(function (o) { return o.value; }).join(",") === "0,5,15,30,60,custom", "presets and custom");
      preset.value = "15"; preset.dispatchEvent(new Event("change")); save.click(); await sleep(60);
      ok(window.__archiveGraceCalls.join(",") === "15", "a preset saves its minutes once");
      preset.value = "custom"; preset.dispatchEvent(new Event("change"));
      ok(!custom.closest("[hidden]") && !custom.disabled, "the custom field is shown and enabled");
      custom.value = "1.5"; save.click(); await sleep(30);
      ok(window.__archiveGraceCalls.length === 1 && /whole number/.test(said()), "fractional minutes are refused without IPC: " + said());
      custom.value = "10081"; save.click(); await sleep(30);
      ok(window.__archiveGraceCalls.length === 1, "the bound holds");
      custom.value = "42"; save.click(); await sleep(60);
      ok(window.__archiveGraceCalls.join(",") === "15,42" && preset.value === "custom" && custom.value === "42", "custom minutes save and stay");
      preset.value = "0"; preset.dispatchEvent(new Event("change")); save.click(); await sleep(60);
      ok(window.__archiveGraceCalls.join(",") === "15,42,0" && !!custom.closest("[hidden]"), "immediate clears it");
    }
  }

  // --- the native session-start dialog
  {
    const T = "Native dialog with 'Allow always' for starting other sessions";
    const ss = sw(panel, "ss");
    ok(!!ss, "renders the session-start dialog switch");
    if (ss) {
      ok(ss.getAttribute("aria-checked") === "false" && !ss.disabled, "off by default, not locked");
      ok(/Deny, Allow once and Allow always/.test(det(T)) && /Off keeps Anthropic's card/.test(det(T)) && /forgets every remembered approval/.test(det(T)), "Details state the dialog, off and forgetting");
      const forget = btn(rowOf(panel, T), "Forget remembered approvals");
      ok(!!forget && !forget.disabled, "two remembered approvals -> an enabled forget button");
      ok(/2 project\/destination approvals remembered/.test(det(T)), "it counts scoped approvals");
      if (forget) {
        forget.click();
        await sleep(60);
        ok(window.__ssForgets === 1 && forget.disabled && /No remembered approvals/.test(det(T)), "forget uses its own bridge call and the row follows");
      }
      ss.click();
      await sleep(60);
      ok(JSON.stringify(window.__ssCalls || []) === "[true]" && ss.getAttribute("aria-checked") === "true", "clicking calls sessionStartAlwaysAllowSet(true) once");
      await sleep(320);
      // A slow write, and a second press while it runs.
      const real = { read: window.cdbExtra.sessionStartAlwaysAllowRead, set: window.cdbExtra.sessionStartAlwaysAllowSet };
      let reads = 0;
      window.cdbExtra.sessionStartAlwaysAllowRead = function () { reads++; return real.read(); };
      window.cdbExtra.sessionStartAlwaysAllowSet = function (v) { return sleep(400).then(function () { return real.set(v); }); };
      ss.click();
      await sleep(20);
      ss.click();
      await sleep(350);
      ok(reads === 0, "the approvals are not counted while the switch still saves: " + reads);
      await sleep(400);
      ok(reads === 1 && ss.getAttribute("aria-checked") === "false", "and once after it, a press meanwhile adds none: " + reads);
      Object.assign(window.cdbExtra, { sessionStartAlwaysAllowRead: real.read, sessionStartAlwaysAllowSet: real.set });
    }
  }

  // --- non-Anthropic gateway models
  {
    const T = "Allow non-Anthropic models";
    const na = sw(panel, "na");
    if (na) {
      ok(na.getAttribute("aria-checked") === "false" && !owed(panel, T), "off, matching the running app");
      na.click();
      await sleep(60);
      ok(na.getAttribute("aria-checked") === "true" && owed(panel, T) && st(panel, T) === "On after a restart", "on while the app runs off: restart owed");
      na.click();
      await sleep(60);
      ok(!owed(panel, T), "switched straight back: nothing owed");
    }
  }

  // --- the two window modes: native titlebar > no window controls > integrated
  const HWC = "Hide window controls", NT = "Native titlebar";
  const wc = sw(panel, "wc"), nt = sw(panel, "nt");
  ok(!!wc && !!nt, "renders both window switches");
  if (wc && nt) {
    ok(wc.getAttribute("aria-checked") === "false" && nt.getAttribute("aria-checked") === "false", "both off by default");
    ok(!wc.disabled && !nt.disabled && st(panel, HWC) === "Off" && st(panel, NT) === "Off", "both live: " + st(panel, HWC) + " / " + st(panel, NT));
    nt.click();
    await sleep(80);
    ok((window.__ntCalls || []).length === 1 && window.__ntCalls[0] === true, "clicking calls nativeTitlebarSet(true) once");
    ok(st(panel, HWC) === "Off - overridden by the native titlebar", "the overridden row says so: " + st(panel, HWC));
    ok(wc.disabled === true && /native titlebar/.test(wc.title), "and its switch is held: " + wc.title);
    const wcBefore = (window.__wcCalls || []).length;
    wc.click();
    await sleep(60);
    ok((window.__wcCalls || []).length === wcBefore, "a click on the held switch writes nothing");
    ok(owed(panel, NT) && !owed(panel, HWC), "only the native row owes a restart");
    nt.click();
    await sleep(80);
    ok(!owed(panel, NT) && wc.disabled === false && st(panel, HWC) === "Off", "flipping back frees the other row: " + st(panel, HWC));
    wc.click();
    await sleep(80);
    ok((window.__wcCalls || []).length === wcBefore + 1 && window.__wcCalls[wcBefore] === true, "the controls switch writes once it is free");
    ok(st(panel, HWC) === "On after a restart" && owed(panel, HWC), "its own restart: " + st(panel, HWC));
    nt.click();
    await sleep(80);
    ok(st(panel, HWC) === "On, but the native titlebar overrides it", "on plus native on is spelled out: " + st(panel, HWC));
    nt.click();
    await sleep(80);
    wc.click();
    await sleep(80);
    ok(!owed(panel, HWC) && !owed(panel, NT), "both back in agreement, nothing owed");
  }
  // A saved mode the running window does not have, with the .jsonc lock.
  {
    window.__ntState = { ok: true, enabled: true, active: false, lockedByJsonc: false, source: "json", envForced: false };
    window.__wcState = { ok: true, enabled: false, active: false, lockedByJsonc: true, source: "jsonc", envForced: false };
    const p = await open(80);
    const wc2 = sw(p, "wc"), nt2 = sw(p, "nt");
    ok(!!wc2 && !!nt2 && nt2.getAttribute("aria-checked") === "true", "the native switch reflects enabled:true from disk");
    ok(st(p, HWC) === "Off - overridden by the native titlebar", "override wording: " + st(p, HWC));
    ok(wc2.disabled && /Set in your overrides file/.test((rowOf(p, HWC).querySelector(".cdbx-lock") || {}).textContent || ""), "the .jsonc lock line stays with it");
    ok(owed(p, NT), "the native row owes a restart on load");
    const seen = window.__relaunchCalls;
    headRestart(p).click();
    await sleep(60);
    ok(window.__relaunchCalls === seen + 1, "the header's Restart now relaunches the app");
    window.__relaunchCalls = seen;
    window.__ntState = null;
    window.__wcState = null;
  }
  // A launcher flag forcing a mode: the switch shows the saved value, no restart owed.
  {
    window.__wcState = { ok: true, enabled: false, active: true, lockedByJsonc: false, source: "default", envForced: true };
    window.__ntState = { ok: true, enabled: false, active: false, lockedByJsonc: false, source: "default", envForced: false };
    let p = await open(80);
    ok(st(p, HWC) === "Off - forced on for this run by a launcher flag", "the forced row names the flag: " + st(p, HWC));
    ok(sw(p, "wc").getAttribute("aria-checked") === "false" && !sw(p, "wc").disabled && !owed(p, HWC), "saved value shown, usable, nothing owed");
    window.__wcState = { ok: true, enabled: true, active: true, lockedByJsonc: false, source: "json", envForced: true };
    p = await open(80);
    ok(st(p, HWC) === "On - forced on for this run by a launcher flag", "saved on, forced on: " + st(p, HWC));
    window.__ntState = { ok: true, enabled: false, active: true, lockedByJsonc: false, source: "default", envForced: true };
    window.__wcState = { ok: true, enabled: true, active: true, lockedByJsonc: false, source: "json", envForced: false };
    p = await open(80);
    ok(st(p, HWC) === "On - overridden by the native titlebar" && !sw(p, "wc").disabled, "a forced native titlebar overrides without holding the switch: " + st(p, HWC));
    ok(st(p, NT) === "Off - forced on for this run by a launcher flag" && sw(p, "nt").getAttribute("aria-checked") === "false", "the native row names the flag: " + st(p, NT));
    ok(!owed(p, HWC) && !owed(p, NT), "no restart owed");
    window.__wcState = null;
    window.__ntState = null;
  }
  // No window had been built when the value was read.
  {
    window.__wcState = { ok: true, enabled: true, active: null, lockedByJsonc: false, source: "json", envForced: false };
    window.__ntState = { ok: true, enabled: true, active: null, lockedByJsonc: false, source: "json", envForced: false };
    const p = await open(80);
    ok(!!sw(p, "wc") && !!sw(p, "nt") && !owed(p, HWC) && !owed(p, NT), "active unknown: nothing owed");
    window.__wcState = null;
    window.__ntState = null;
  }

  // --- Transparent window and its live slider
  {
    const WT = "Transparent window";
    let p = await open(80);
    const wt = sw(p, "wt");
    ok(!!wt, "renders the Transparent window switch");
    if (wt) {
      const wtRow = wt.closest(".cdbx-row");
      const range = wtRow.querySelector("input[type=range]");
      const val = function () { return wtRow.querySelector(".cdbx-range-val").textContent; };
      const hint = function () { return wtRow.querySelector(".cdbx-range-hint").textContent; };
      ok(!!range && range.min === "0" && range.max === "90" && range.step === "5", "a 0-90 % slider in steps of 5");
      ok(wtRow.querySelector(".cdbx-range-label").textContent === "Transparency" && range.value === "20" && val() === "20%" && !range.disabled, "shows the saved 20 %");
      ok(hint() === "Saved now - applies once the transparent window is active", "says it saves for later: " + hint());
      wt.click();
      await sleep(80);
      ok(window.__wtCalls && window.__wtCalls[0] === true, "the switch writes true");
      ok(st(p, WT) === "On after a restart" && owed(p, WT), "and a restart is owed: " + st(p, WT));
      wt.click();
      await sleep(80);
      ok(!owed(p, WT), "flipping back owes nothing");
      range.value = "50";
      range.dispatchEvent(new Event("input"));
      await sleep(40);
      ok(val() === "50%" && !(window.__wtlPreview || []).length, "dragging updates the label, no preview while opaque");
      range.dispatchEvent(new Event("change"));
      await sleep(60);
      ok(window.__wtlSet && window.__wtlSet.length === 1 && window.__wtlSet[0] === 0.5, "releasing saves 0.5: " + JSON.stringify(window.__wtlSet));
    }
    window.__wtState = { ok: true, enabled: true, active: true, level: 0.6, levelSource: "json",
      levelSetBy: "windowTransparencyLevel", levelLocked: false, levelEnvForced: false, lockedByJsonc: false,
      source: "json", envForced: false, nativeTitlebar: false };
    window.__wtlPreview = [];
    window.__wtlSet = [];
    p = await open(80);
    const wtRow2 = sw(p, "wt").closest(".cdbx-row");
    const range2 = wtRow2.querySelector("input[type=range]");
    ok(range2.value === "60" && wtRow2.querySelector(".cdbx-range-hint").textContent === "Applies live", "a transparent window shows 60 % and applies live");
    ok(!owed(p, WT), "nothing owed while the switch matches the window");
    range2.value = "40";
    range2.dispatchEvent(new Event("input"));
    await sleep(40);
    ok(window.__wtlPreview.length >= 1 && window.__wtlPreview[window.__wtlPreview.length - 1] === 0.4 && window.__wtlSet.length === 0, "input previews without saving");
    range2.dispatchEvent(new Event("change"));
    await sleep(60);
    ok(window.__wtlSet.length === 1 && window.__wtlSet[0] === 0.4, "change saves it");
    const lockedRow = async function (patch) {
      window.__wtState = Object.assign({}, window.__wtState, patch);
      const q = await open(80);
      const r = sw(q, "wt").closest(".cdbx-row");
      return { disabled: r.querySelector("input[type=range]").disabled, hint: r.querySelector(".cdbx-range-hint").textContent, lock: (r.querySelector(".cdbx-lock") || { textContent: "" }).textContent };
    };
    let lk = await lockedRow({ levelSource: "jsonc-locked", levelSetBy: "windowTransparencyLevel", levelLocked: true });
    ok(lk.disabled && lk.hint === "" && lk.lock === "Set in your overrides file. Open the file", "a .jsonc level disables the slider, with the frame's lock line: " + lk.lock);
    lk = await lockedRow({ levelSource: "jsonc-locked", levelSetBy: "windowOpacity", levelLocked: true });
    ok(lk.disabled && lk.hint === "The key there is windowOpacity." && !!lk.lock, "the legacy key is named: " + lk.hint);
    lk = await lockedRow({ levelSource: "env", levelSetBy: "CLAUDE_WINDOW_TRANSPARENCY_LEVEL", levelLocked: false, levelEnvForced: true });
    ok(lk.disabled && lk.hint === "Set by CLAUDE_WINDOW_TRANSPARENCY_LEVEL - unset it to change this here", "the env var disables it: " + lk.hint);
    lk = await lockedRow({ levelSource: "env", levelSetBy: "CLAUDE_WINDOW_OPACITY", levelLocked: false, levelEnvForced: true });
    ok(lk.disabled && /^Set by CLAUDE_WINDOW_OPACITY /.test(lk.hint), "the legacy env var is named: " + lk.hint);
    window.__wtState = { ok: true, enabled: false, active: true, level: 0.2, levelSource: "default",
      levelSetBy: "windowTransparencyLevel", levelLocked: false, levelEnvForced: false, lockedByJsonc: false,
      source: "default", envForced: true, nativeTitlebar: false };
    p = await open(80);
    ok(!owed(p, WT) && st(p, WT) === "Off - decided for this run by CLAUDE_WINDOW_TRANSPARENCY", "no restart when the env var decides: " + st(p, WT));
    window.__wtState = { ok: true, enabled: true, active: false, level: 0.2, levelSource: "default",
      levelSetBy: "windowTransparencyLevel", levelLocked: false, levelEnvForced: false, lockedByJsonc: false,
      source: "json", envForced: false, nativeTitlebar: true };
    p = await open(80);
    ok(!owed(p, WT) && st(p, WT) === "On - inactive while the native titlebar is on", "native titlebar: inactive, nothing owed: " + st(p, WT));
    window.__wtState = null;
  }

  // --- theme picker: on with nothing on disk
  panel = await open(80);
  const pick = sw(panel, "pick");
  ok(!!pick, "the theme picker switch renders");
  if (pick) {
    ok(pick.getAttribute("aria-checked") === "true" && st(panel, "Theme picker") === "On", "on when nothing turned it off");
    pick.click();
    await sleep(60);
    ok(window.__pickerCalls.length === 1 && window.__pickerCalls[0] === false && st(panel, "Theme picker") === "Off", "clicking calls pickerSet(false) once");
    pick.click();
    await sleep(60);
    ok(pick.getAttribute("aria-checked") === "true", "and it turns back on");
  }

  // --- the frame's search: rows are hidden, never rebuilt
  {
    const visibleSects = function () { return secTitles(panel).join(","); };
    const switchesBefore = panel.querySelectorAll(".cdbx-switch").length;
    await type("files quick open");
    ok(visibleSects() === "Code" && shownRows(panel).join(",") === "Files quick open", "a title match leaves only its row: " + shownRows(panel).join(","));
    ok(panel.querySelectorAll(".cdbx-switch").length === switchesBefore && window.__quickOpenCalls.length === 1, "no row was rebuilt, no write fired again");
    await type("gallery");
    ok(visibleSects() === "App and window", "a word in the sentence: " + visibleSects());
    await type("keep this session button");
    ok(shownRows(panel).join(",") === "Auto-archive delay after a PR merges or closes" &&
       rowOf(panel, "Auto-archive delay after a PR merges or closes").querySelector("details").open, "a word only in Details opens them: " + shownRows(panel).join(","));
    await type("deepseek");
    ok(visibleSects() === "Models and 3P", "a word in the model rows: " + visibleSects());
    await type("no such feature");
    ok(!shownRows(panel).length && !panel.querySelector(".cdbx-nohit").hidden &&
       panel.querySelector(".cdbx-nohit").textContent === "Nothing on this page matches \"no such feature\".", "nothing matches, and the page says so");
    await type("");
    ok(secTitles(panel).length === 5 && panel.querySelector(".cdbx-nohit").hidden, "clearing brings everything back");
  }

  // --- .jsonc locks: toggles, editors and the select all say so
  document.getElementById("row-account").click();
  await sleep(30);
  window.__quickOpenState = { ok: true, enabled: true, lockedByJsonc: true, source: "jsonc-locked" };
  window.__pickerState = { ok: true, enabled: false, lockedByJsonc: true };
  window.__archiveGraceState = { ok: true, minutes: 30, lockedByJsonc: true, warning: null };
  const realAuthors = window.cdbExtra.autoFixAuthorRead, realInstr = window.cdbExtra.codeInstructionsRead;
  window.cdbExtra.autoFixAuthorRead = function () { return Promise.resolve({ ok: true, entries: ["github.com/x"], lockedByJsonc: true }); };
  window.cdbExtra.codeInstructionsRead = function () { return Promise.resolve({ ok: true, text: "hi", max: 50000, lockedByJsonc: true }); };
  panel = await open(80);
  const lockLine = function (title) { const n = rowOf(panel, title).querySelector(".cdbx-lock"); return n ? n.textContent : ""; };
  ok(lockLine("Files quick open") === "Set in your overrides file. Open the file" && sw(panel, "qo").disabled &&
     sw(panel, "qo").getAttribute("aria-checked") === "true", "a locked switch: real value, disabled, lock line");
  ok(sw(panel, "pick").getAttribute("aria-checked") === "false" && sw(panel, "pick").disabled && !!lockLine("Theme picker"), "the picker too");
  {
    const preset2 = panel.querySelector("#cdbx-archive-grace-preset");
    const T = "Auto-archive delay after a PR merges or closes";
    ok(!!preset2 && preset2.value === "30" && preset2.disabled && rowOf(panel, T).querySelector('button[aria-label="Save archive delay"]').disabled && !!lockLine(T),
       "a locked archive delay shows its value, disabled, with the lock line");
    window.__archiveGraceState = null;
  }
  ok(!!lockLine("Trusted Auto-fix PR authors") && panel.querySelector("#cdbx-autofix-authors").disabled &&
     btn(rowOf(panel, "Trusted Auto-fix PR authors"), "Save trusted authors").disabled, "a locked author list: lock line, editor disabled");
  ok(!!lockLine("Code session instructions") && panel.querySelector("#cdbx-code-instructions").disabled &&
     btn(rowOf(panel, "Code session instructions"), "Save instructions").disabled, "locked instructions: lock line, editor disabled");
  window.cdbExtra.autoFixAuthorRead = realAuthors;
  window.cdbExtra.codeInstructionsRead = realInstr;

  // --- large sessions against three more fixtures
  async function remountTl(state) {
    document.getElementById("row-account").click();
    await sleep(30);
    window.__tlState = state;
    const p = await open(80);
    const s = sw(p, "tl"), T = "Load large sessions in full";
    return s ? { sw: s, state: st(p, T), owed: owed(p, T), row: rowOf(p, T) } : null;
  }
  {
    const base = { ok: true, mainMiB: 512, subagentMiB: 384 };
    const locked = await remountTl(Object.assign({}, base, { enabled: true, lockedByJsonc: true, source: "jsonc-locked",
      activeNow: true, activeMainMiB: 512, activeSubagentMiB: 384, pendingRestart: false }));
    ok(!!locked && locked.sw.getAttribute("aria-checked") === "true" && locked.sw.disabled && !!locked.row.querySelector(".cdbx-lock"), "locked: real state, disabled, lock line");
    ok(!!locked && locked.state === "On - 512 MiB main, 384 MiB subagents" && !locked.owed, "hand-set sizes are shown, nothing owed: " + (locked && locked.state));
    const changed = await remountTl(Object.assign({}, base, { mainMiB: 300, subagentMiB: 192, enabled: true,
      lockedByJsonc: false, source: "json", activeNow: true, activeMainMiB: 256, activeSubagentMiB: 192, pendingRestart: true }));
    ok(!!changed && changed.state === "On after a restart" && changed.owed, "sizes edited since start: " + (changed && changed.state));
    const offRunning = await remountTl(Object.assign({}, base, { mainMiB: 256, subagentMiB: 192, enabled: false,
      lockedByJsonc: false, source: "default", activeNow: true, activeMainMiB: 256, activeSubagentMiB: 192, pendingRestart: true }));
    ok(!!offRunning && offRunning.state === "Off after a restart" && offRunning.owed, "off while the app runs on: " + (offRunning && offRunning.state));
    window.__tlState = undefined;
    await remountTl(undefined);
  }
  window.__quickOpenState = undefined;
  window.__pickerState = { ok: true, enabled: true, lockedByJsonc: null };

  // --- win32: "Linux only" answers hide the row and its empty section
  {
    window.__cuEscState = { ok: false, error: "Escape stops Computer Use is Linux only" };
    let p = await open(80);
    ok(!rowOf(p, "Escape stops Computer Use") || rowOf(p, "Escape stops Computer Use").hidden, "no Escape row");
    ok(secTitles(p).join("|") === "Chat|Code|App and window|Models and 3P", "and no empty Computer Use section: " + secTitles(p).join("|"));
    window.__cuEscState = undefined;
    p = await open(80);
    ok(secTitles(p).indexOf("Computer Use") >= 0, "Linux again: the section is back");
  }
  const hidden = function (p, title) { const r = rowOf(p, title); return !r || r.hidden; };
  // GitHub alert callouts and Alert icons
  {
    let p = await open(80);
    const ga = p.querySelector('.cdbx-switch[aria-label="GitHub alert callouts"]');
    const gi = p.querySelector('.cdbx-switch[aria-label="Alert icons"]');
    ok(!!ga && !!gi && ga.getAttribute("aria-checked") === "false" && gi.getAttribute("aria-checked") === "false", "both GitHub alert switches start off");
    if (ga && gi) {
      ga.click(); await sleep(40); gi.click(); await sleep(40);
      ok((window.__ghAlertsCalls || []).join(",") === "true" && ga.getAttribute("aria-checked") === "true" &&
         (window.__ghIconsCalls || []).join(",") === "true" && gi.getAttribute("aria-checked") === "true", "both toggle live");
      ga.click(); await sleep(40); gi.click(); await sleep(40);
      ok(ga.getAttribute("aria-checked") === "false" && gi.getAttribute("aria-checked") === "false", "and restore");
    }
    window.__ghAlertsState = { ok: false, error: "GitHub alert callouts are Linux only" };
    window.__ghIconsState = { ok: false, error: "GitHub alert callouts are Linux only" };
    p = await open(80);
    ok(hidden(p, "GitHub alert callouts") && hidden(p, "Alert icons"), "win32: both hide");
    window.__ghAlertsState = undefined;
    window.__ghIconsState = undefined;
  }
  await chatRows(open, hidden);
  // Sessions in the sidebar
  {
    let p = await open(80);
    const ss = p.querySelector('.cdbx-switch[aria-label="Sessions in the sidebar"]');
    ok(!!ss && ss.getAttribute("aria-checked") === "false", "Sessions in the sidebar starts off");
    if (ss) {
      ss.click(); await sleep(40);
      ok((window.__sidebarSessionsCalls || []).join(",") === "true" && ss.getAttribute("aria-checked") === "true", "toggles live");
      ss.click(); await sleep(40);
      ok(ss.getAttribute("aria-checked") === "false", "and restores");
    }
    window.__sidebarSessionsState = { ok: false, error: "the Sessions sidebar row is Linux only" };
    p = await open(80);
    ok(hidden(p, "Sessions in the sidebar"), "win32: hides");
    window.__sidebarSessionsState = undefined;
  }
  // Model favorites: the Configure panel
  {
    const KEY = "cdbModelFavoritesCatalog", NOTE = "The model list appears here", eff = [{ id: "high", name: "High" }];
    const MODELS = [{ id: "o", name: "Opus 5.6", section: "main", efforts: eff }, { id: "p", name: "Claude Opus 4.6", section: "overflow", efforts: eff },
      { id: "h", name: "Anthropic: Haiku 5.5", section: "main", efforts: [] }, { id: "l", name: "Opus 9", section: "legacy", efforts: [] },
      { id: "__default", name: "Default", section: "main", efforts: [] }];
    const conf = function (p) { return p.querySelector("#cdbx-model-favorites-config"); };
    const fold = function (p) { return p.querySelector('button[aria-controls="cdbx-model-favorites-config"]'); };
    localStorage.removeItem(KEY);
    window.__modelFavState = { items: [{ id: "latest:opus" }, { id: "effort:high" }, { id: "ultracode" }] };
    let p = await open(80);
    fold(p).click(); await sleep(40);
    ok(conf(p).textContent.includes(NOTE) && conf(p).textContent.includes("open the Code tab") && !conf(p).querySelector(".cdbx-lock"), "Model favorites: no model list yet, and the panel says what to do");
    window.__modelFavOnSet = function () { setTimeout(function () { localStorage.setItem(KEY, JSON.stringify(MODELS)); }, 200); };
    p.querySelector('.cdbx-switch[aria-label="Model favorites"]').click(); await sleep(1200);
    ok(!conf(p).textContent.includes(NOTE) && conf(p).querySelectorAll(".cdbx-mf-item").length === 3, "the open panel fills once the bar has stored the list");
    const add = Array.from(conf(p).querySelector('select[aria-label="Add model"]').options).map(function (o) { return o.textContent; }).join("|");
    ok(add === "+ Add model|Opus|Anthropic: Haiku 5.5", "a custom model is offered by its full name, no legacy or default row: " + add);
    const vers = Array.from(conf(p).querySelector('select[aria-label="Version of Opus"]').options).map(function (o) { return o.textContent; }).join("|");
    ok(vers === "4.6|5.6|Latest", "the versions of a family: " + vers);
    ok(conf(p).querySelectorAll(".cdbx-mf-note").length === 2, "effort and Ultracode entries say when they are shown");
    fold(p).click(); localStorage.setItem(KEY, JSON.stringify(MODELS.slice(0, 1))); fold(p).click(); await sleep(40);
    ok(conf(p).querySelector('select[aria-label="Version of Opus"]').options.length === 2, "opening the panel reads the list again");
    window.__modelFavState = { viewLockedByJsonc: true };
    p = await open(80);
    fold(p).click(); await sleep(40);
    ok(!!conf(p).querySelector(".cdbx-lock") && conf(p).querySelector('select[aria-label="Position of the favorites"]').disabled &&
      !p.querySelector('.cdbx-switch[aria-label="Model favorites"]').disabled, "only the view in the .jsonc: the panel says so, the switch works");
    localStorage.setItem(KEY, JSON.stringify([{ id: "o1", name: "Opus 5.6 1M", long: true, efforts: [] }, { id: "o0", name: "Opus 5.6", efforts: [] },
      { id: "s1", name: "Sonnet 5.6 1\u00a0jt", long: true, efforts: [] }, { id: "s0", name: "Sonnet 4.6", efforts: [] }, { id: "c", name: "Haiku 5.5 1M", efforts: [] }]));
    window.__modelFavState = { items: [{ id: "latest:opus" }, { id: "latest:sonnet" }] };
    p = await open(80);
    fold(p).click(); await sleep(40);
    const opts = function (label) { return Array.from(conf(p).querySelector('select[aria-label="' + label + '"]').options).map(function (o) { return o.textContent; }).join("|"); };
    ok(opts("Version of Opus") === "5.6 1M|5.6|Latest" && opts("Version of Sonnet") === "4.6|5.6 1\u00a0jt|Latest", "1M rows belong to their family: " + opts("Version of Opus") + " / " + opts("Version of Sonnet"));
    ok(opts("Add model") === "+ Add model|Opus|Sonnet|Haiku 5.5 1M", "a name that only ends in 1M does not: " + opts("Add model"));
    window.__modelFavState = { ok: false, error: "the model favorites bar is Linux only" };
    p = await open(80);
    ok(hidden(p, "Model favorites"), "win32: hides");
    window.__modelFavState = undefined; window.__modelFavOnSet = undefined; localStorage.removeItem(KEY);
  }
  // System info and its temperature unit
  {
    const unitSel = 'select[aria-label="Temperature unit"]';
    let p = await open(80);
    const si = p.querySelector('.cdbx-switch[aria-label="System info in the side panel"]');
    ok(!!si && si.getAttribute("aria-checked") === "false", "System info switch, off by default");
    if (si) { si.click(); await sleep(40); ok((window.__sysInfoCalls || []).join(",") === "true", "System info toggles live"); }
    const unit = p.querySelector(unitSel);
    ok(!!unit && unit.value === "F" && !unit.disabled && unit.closest(".cdbx-list") === si.closest(".cdbx-list"), "the unit select sits in the same section, Fahrenheit");
    if (unit) {
      unit.value = "C"; unit.dispatchEvent(new Event("change")); await sleep(40);
      ok((window.__sysUnitCalls || []).join(",") === "C" && unit.value === "C" && !unit.disabled, "choosing Celsius saves it");
      window.__sysUnitFail = true;
      unit.value = "F"; unit.dispatchEvent(new Event("change")); await sleep(40);
      ok(unit.value === "C" && !unit.disabled, "a failed save rolls back");
      window.__sysUnitFail = false;
    }
    window.__sysUnitState = { ok: true, unit: "C", lockedByJsonc: true };
    p = await open(80);
    ok(p.querySelector(unitSel).disabled && p.querySelector(unitSel).value === "C" && !!rowOf(p, "Temperature unit").querySelector(".cdbx-lock"), "a .jsonc value locks the select, with the lock line");
    window.__sysUnitState = undefined;
    window.__sysInfoState = { ok: false, error: "System info in the side panel is Linux only" };
    window.__sysUnitState = { ok: false, error: "System info in the side panel is Linux only" };
    p = await open(80);
    ok(hidden(p, "System info in the side panel") && hidden(p, "Temperature unit"), "win32: the switch and the unit hide");
    window.__sysInfoState = undefined;
    window.__sysUnitState = undefined;
    window.__sysInfoOn = false;
  }
  // Jira: the fold behind Configure / Set up, the scope popover, Test, Save.
  panel = await open(80);
  const jiraToken = document.getElementById("cdbx-jira-token");
  ok(!!jiraToken, "renders the Jira form");
  if (jiraToken) {
    const card = jiraToken.closest(".cdbx-row");
    const foldBtn = card.querySelector('button[aria-controls="cdbx-jira-config"]');
    const foldBody = document.getElementById("cdbx-jira-config");
    ok(!!foldBtn && !!foldBody && foldBody.hidden === true && foldBtn.getAttribute("aria-expanded") === "false" && foldBtn.textContent === "Configure",
       "the form starts folded behind Configure when site and token are saved: " + (foldBtn && foldBtn.textContent));
    ok(/Off means no Jira row and no requests to Jira/.test(det("Jira issue tracker")) && /encrypted by the system keyring/.test(det("Jira issue tracker")), "Details keep the token statement");
    foldBtn.click();
    ok(foldBody.hidden === false && foldBtn.getAttribute("aria-expanded") === "true" && foldBtn.textContent === "Hide", "Configure opens it");
    const field = jiraToken.closest(".cdbx-jira-field");
    const info = field && field.querySelector('button[aria-label="Which scopes the token needs"]');
    const pop = info && document.getElementById(info.getAttribute("aria-controls") || "");
    ok(!!info && !!pop, "the token label has an i that controls a scope popover");
    if (info && pop) {
      const shown = function () { return !pop.hidden && info.getAttribute("aria-expanded") === "true"; };
      ok(!shown(), "the popover starts hidden");
      info.parentElement.dispatchEvent(new MouseEvent("mouseenter"));
      ok(shown(), "hover shows it");
      info.parentElement.dispatchEvent(new MouseEvent("mouseleave"));
      ok(!shown(), "leaving hides it");
      info.dispatchEvent(new FocusEvent("focus"));
      ok(shown(), "keyboard focus shows it");
      ok(pop.firstElementChild && pop.firstElementChild.textContent === "A classic token needs no scopes. A scoped token needs these:", "it opens with the classic-token line");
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
      ok(shown(), "a pinned popover stays on blur");
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      ok(!shown(), "Escape closes it");
      info.click();
      pop.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
      ok(shown(), "a click inside keeps it");
      document.body.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
      ok(!shown(), "a click outside closes it");
    }
    btn(card, "Test connection").click();
    await sleep(80);
    const state = card.querySelector(".cdbx-jira-status");
    ok(state.textContent === "Connected as Ada \u00b7 scoped token", "the head line names the token type: " + state.textContent);
    const lines = Array.prototype.map.call(card.querySelectorAll(".cdbx-jira-checks li"), function (li) { return li.getAttribute("data-state") + " " + li.textContent; });
    ok(lines.join(" | ") === "ok Tickets: OK | failed Board and Backlog: Probably missing read:board-scope:jira-software (inferred). The list groups by status instead. | not-checked Board view columns: Not checked: no project with a board",
       "one line per feature: " + lines.join(" | "));
    const view = function (site, tokenSet) {
      return { ok: true, enabled: true, locked: false, site: site, email: "dev@example.com", tokenSet: tokenSet, keyringOk: true, keyringBackend: "gnome_libsecret",
        template: "", defaultTemplate: "Work on {{key}}", scopes: [] };
    };
    const saveBtn = btn(card, "Save site, email and token");
    ok(!!btn(card, "Forget token") && !!btn(card, "Save template") && !!btn(card, "Reset template"), "the other three actions are there");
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
    ok(state.textContent === "The site changed, so the saved token was cleared. Enter the API token for https://other.atlassian.net and save again.", "a new site says the token was cleared: " + state.textContent);
    ok(window.__jiraSets.length === 2 && !("token" in window.__jiraSets[1]), "one pref:set per save");
    ok(st(panel, "Jira issue tracker") === "On - not set up", "without a token the row says it is not set up: " + st(panel, "Jira issue tracker"));
    window.__jiraSetRes = null;
    {
      const js = card.querySelector(".cdbx-switch"), real = window.cdbExtra.jiraPrefSet, test = btn(card, "Test connection") || btn(card, "Test");
      window.cdbExtra.jiraPrefSet = function (f) { return sleep(60).then(function () { return real(f); }); };
      window.__jiraSets = [];
      js.click();
      await sleep(20);
      js.click();
      siteIn.value = "https://typing";
      await sleep(500);
      ok(siteIn.value === "https://typing" && window.__jiraSets.length === 1 && js.getAttribute("aria-checked") === "false", "Jira off, pressed again while it saves: one write, what is typed in the form stays: " + siteIn.value);
      ok(!!test && test.disabled, "and Test waits for the switch");
      foldBtn.click();
      js.click();
      await sleep(200);
      ok(js.getAttribute("aria-checked") === "true" && foldBody.hidden === false && siteIn.value === "https://typing", "on without a token: the form opens, the text is still there");
      window.cdbExtra.jiraPrefSet = real;
    }
    foldBtn.click();
    ok(foldBody.hidden === true && foldBtn.getAttribute("aria-expanded") === "false" && foldBtn.textContent === "Set up", "Hide folds it again: " + foldBtn.textContent);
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
    return document.querySelector(".cdbx-panel");
  }

  window.__cubgState = Object.assign({}, base);
  let panel = await remount();
  let sw = panel.querySelector(SW);
  ok(!!sw, "renders the background display row");
  if (!sw) return;
  let row = sw.closest(".cdbx-row");
  const badge = row.querySelector(".cdbx-title .cdbx-exp");
  ok(!!badge && badge.textContent === "Experimental", "the title carries the Experimental badge");
  ok(row.querySelector(".cdbx-title-t").textContent === "Computer Use on a background display", "titled Computer Use on a background display");
  ok(/next Computer Use start/.test(row.querySelector(".cdbx-foldbody").textContent), "the Details say it applies from the next Computer Use start");
  ok(row.querySelector(".cdbx-caution").textContent.indexOf("Computer Use refuses to act while that display is not running.") === 0,
     "the fail-closed caution is visible before switching on");
  ok(rowState(row) === "Off - no display chosen yet (Set up)", "state with nothing chosen: " + rowState(row));
  ok(!sw.disabled, "the switch is usable when the .jsonc does not lock it");

  const owed = function () { return /Computer Use on a background display/.test(noticeText(document.querySelector(".cdbx-panel"), "restart")); };
  ok(!owed() && !row.querySelector(".cdbx-tag"), "off KDE: no restart owed and no Restart tag");

  // A KDE session that started in kwin mode: the row is a restart row.
  window.__cubgState = Object.assign({}, base, { config: { enabled: false, kind: "x11", display: ":99" },
    startedWith: { enabled: false, kwinMode: true, kdeWayland: true, restartOnChange: true } });
  panel = await remount();
  sw = panel.querySelector(SW);
  row = sw.closest(".cdbx-row");
  ok(!owed(), "kwin session, nothing flipped: nothing owed");
  sw.click();
  await sleep(30);
  ok(owed() && !btn(panel, "Restart now").hidden && rowState(row) === "On after a restart",
     "kwin session: flipping on owes a restart, with the header button: " + rowState(row));
  sw.click();
  await sleep(30);
  ok(!owed(), "and flipping back clears it");
  window.__cubgState = Object.assign({}, base, { enabled: true, config: { enabled: true, kind: "x11", display: ":99" },
    startedWith: { enabled: false, kwinMode: true, kdeWayland: true, restartOnChange: true } });
  panel = await remount();
  const fold = panel.querySelector(SW).closest(".cdbx-row").querySelector(".cdbx-foldbody");
  ok(/takes effect after a restart/.test(fold.textContent) && !/next Computer Use start/.test(fold.textContent),
     "kwin session: the row Details say a restart, not the next Computer Use start");
  const pg = await openSetup(panel);
  ok(!!pg && /takes effect after a restart/.test(sect(pg, "cubg-status").textContent), "kwin session: so does the setup page");
  ok(!!pg && owed() && !btn(pg, "Restart now").hidden,
     "kwin session, saved differs from start: the setup page offers Restart now");
  window.__cubgCalls = { set: [], thumb: [], probe: [], test: 0 };

  // Partial install: one channel missing in the preload -> no row at all.
  const savedProbe = window.cdbExtra.cuBackgroundProbe;
  delete window.cdbExtra.cuBackgroundProbe;
  panel = await remount();
  ok(!panel.querySelector(SW) && !rowOf(panel, "Computer Use on a background display"),
     "an older preload without the whole cuBackground* bridge gets no row");
  window.cdbExtra.cuBackgroundProbe = savedProbe;

  // The downstream Windows build: the main side answers "Linux only". The
  // whole Computer Use entry is absent there (the "windows" fixture pins the
  // nav to Models alone); the row must still hide itself on that answer.
  window.__cubgState = { ok: false, error: "Computer Use on a background display is Linux only" };
  panel = await remount();
  ok(!!panel.querySelector(SW) && panel.querySelector(SW).closest(".cdbx-row").hidden, "a 'Linux only' read hides the row");

  // Locked by the hand-edited .jsonc: switch disabled, page read-only.
  window.__cubgState = Object.assign({}, base, { enabled: true, lockedByJsonc: true, source: "jsonc",
    config: { enabled: true, kind: "x11", display: ":99" }, path: "/home/u/.config/Claude/claude-desktop-extra.jsonc" });
  panel = await remount();
  sw = panel.querySelector(SW);
  ok(!!sw && sw.disabled && sw.getAttribute("aria-checked") === "true", "locked: the switch shows on and is disabled");
  ok(!!sw && /Set in your overrides file\. Open the file$/.test(sw.closest(".cdbx-row").querySelector(".cdbx-lock").textContent),
     "locked: the row says where the value is");
  let page = await openSetup(panel);
  ok(!!page, "Set up opens the setup page in the same panel");
  if (page) {
    ok(/read-only/.test(noticeText(page, "locked")), "locked: the page says it is read-only and why");
    ok(footLines(page).join("|") === "Your own overrides=claude-desktop-extra.jsonc", "locked: and the footer links the .jsonc: " + footLines(page).join("|"));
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
  ok(document.querySelector(".cdbx-panel .cdbx-head h1").textContent.indexOf("Computer Use on a background display") === 0 &&
     !!document.querySelector(".cdbx-panel .cdbx-head h1 .cdbx-exp"), "the page heading carries the badge too");
  ok(!page.querySelector(".cdbx-search") && footLines(page).length === 0 && !btn(page, "Reset this page") && !!page.querySelector(".cdbx-foot"),
     "no search, no config line while unlocked, no page reset");
  ok(Array.from(page.querySelectorAll(".cdbx-sect")).map(function (n) { return n.getAttribute("data-cdbx-section"); }).join("|") === "cubg-status|cubg-displays|cubg-start",
     "sections Status, Displays, Start display 2");
  textBudget(page, "background setup page", 380);
  keyboardContract(page, "background setup page");
  ok(/Display 1 is your desktop/.test(page.querySelector(".cdbx-about").textContent) &&
     /You start display 2 yourself/.test(page.querySelector(".cdbx-about").textContent),
     "About explains display 1 vs display 2 and who starts it");
  const own = page.querySelector('.cdbx-cubg-cand[data-display=":0"]');
  ok(!!own && /your desktop/.test(own.textContent), "the own desktop is listed and labelled");
  ok(!!own && !own.querySelector(".cdbx-cubg-select") && !own.querySelector(".cdbx-cubg-preview"),
     "the own desktop has no Select and no preview");
  ok(window.__cubgCalls.probe.indexOf(":0") < 0, "the own desktop is never probed: " + window.__cubgCalls.probe.join(","));
  ok(window.__cubgCalls.thumb.length === 0, "opening the page takes no preview");
  const c99 = page.querySelector('.cdbx-cubg-cand[data-display=":99"]');
  ok(!!c99 && /1280x800, 1 output, supported, window manager: Xfwm4/.test(c99.textContent),
     "a candidate shows the probe: " + (c99 ? c99.querySelector(".cdbx-one").textContent : ""));
  ok(!!c99 && c99.querySelectorAll(".cdbx-cubg-restr li").length === 2, "and the restrictions as text");
  const weston = page.querySelector('.cdbx-cubg-cand[data-display="wayland-weston"]');
  ok(!!weston && weston.querySelector(".cdbx-cubg-select").disabled && /not supported/.test(weston.textContent),
     "an unsupported display cannot be selected and says why");
  ok(/Not running/.test(page.querySelector('.cdbx-cubg-cand[data-display=":97"]').textContent), "a dead socket reads Not running");
  ok(page.querySelector(".cdbx-cubg-test").disabled, "Test is disabled until a display is chosen");
  ok(/from the next Computer Use start/.test(sect(page, "cubg-status").textContent),
     "off KDE: the page says from the next Computer Use start");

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
  ok(!!busyRow && /^Busy - /.test(busyRow.querySelector(".cdbx-one").textContent) && !busyRow.querySelector(".cdbx-cubg-select").disabled &&
     !/not supported/.test(busyRow.textContent), "a busy probe reads Busy - press Refresh, Select not disabled: " + (busyRow ? busyRow.querySelector(".cdbx-one").textContent : ""));

  // Copy: the clipboard API when it works, else the text is selected.
  page.querySelector(".cdbx-cubg-recipe details").open = true;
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
  ok(!/Install /.test(recipes[0].textContent) && rowState(recipes[0]) === "" && /Install Arch: xorg-server-xephyr/.test(recipes[1].textContent) &&
     rowState(recipes[1]) === "Not installed", "a missing tool names its packages and says so, an installed one does not");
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
  page = document.querySelector(".cdbx-panel");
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
  window.__cubgState = Object.assign({}, base, { enabled: true, valid: false, error: "bad display", config: { enabled: true, kind: "x11", display: ":97" } });
  document.querySelector(".cdbx-cubg-back").click();
  await sleep(60);
  const bad = document.querySelector(".cdbx-panel " + SW).closest(".cdbx-row");
  ok(/setting invalid, Computer Use refuses to act/.test(rowState(bad)) && /Invalid setting: bad display/.test(bad.querySelector(".cdbx-foldbody").textContent),
     "an invalid setting is on the row: " + rowState(bad));
  document.querySelector(".cdbx-panel " + SW).closest(".cdbx-row").querySelector(".cdbx-btn").click();
  await sleep(60);

  ok(document.querySelector(".cdbx-head-act .cdbx-cubg-back").textContent === "Back" && document.querySelector(".cdbx-cubg-back").title === "Back to Computer Use", "the setup page's Back is in the header and says where it goes");
  document.querySelector(".cdbx-cubg-back").click();
  await sleep(40);
  ok(!!document.querySelector(".cdbx-panel " + SW) && document.querySelector(".cdbx-panel .cdbx-head h1").textContent === "Computer Use",
     "Back returns to the Computer Use page");
}

// The Computer Use page on the frame: header, search, sections, footer, the
// always visible words, the search into Details and the reset.
async function cuFrame(cuItem) {
  const open = async function () { document.getElementById("row-account").click(); await sleep(20); cuItem.click(); await sleep(200); return document.querySelector(".cdbx-panel"); };
  const realCus = window.__cusState;
  window.__cusState = { ok: true, rows: window.__cusRows(undefined, { status: "ok", fact: "device keyed, computer tools offered", note: "n" }),
    actions: { resetScreenSharing: true }, screenshots: { ask: true, kwin: false, filtering: "filtered", session: "X11" } };
  let panel = await open();
  await frameContract("Computer Use", ["Saved by this page=claude-desktop-extra.json", "Your own overrides=claude-desktop-extra.jsonc"]);
  if (!panel.classList.contains("cdbx-frame")) return;
  keyboardContract(panel, "Computer Use page");
  textBudget(panel, "Computer Use page", 380);
  ok(!panel.querySelector(".cdbx-notice"), "normal state: no notice");
  ok(!!sect(panel, "status") && !!sect(panel, "options"), "sections status and options");
  ok(!!rowOf(panel, "Cloud tasks") && /can use this screen/.test(rowOf(panel, "Cloud tasks").textContent) &&
     rowOf(panel, "Cloud tasks").querySelector(".cdbx-cus-ok").textContent === "OK", "Cloud tasks: the device row's state");
  ok(!!btn(rowOf(panel, "This desktop"), "Reset screen sharing") && /forgets the remembered permission/.test(rowOf(panel, "This desktop").textContent) &&
     /Only one session can control the computer at a time/.test(rowOf(panel, "This desktop").textContent), "This desktop: the reset and what it does");
  await type("kwin");
  ok(shownRows(panel).indexOf("Show the glow while Claude uses the computer") < 0 || shownRows(panel).length > 0, "search runs");
  await type("keyboard_grouping");
  ok(shownRows(panel).join("|") === "Escape stops Computer Use" && rowOf(panel, "Escape stops Computer Use").querySelector("details").open,
     "a word only in Details opens them: " + shownRows(panel).join("|"));
  await type("");
  ok(shownRows(panel).indexOf("In use by a session") < 0 && shownRows(panel).indexOf("Sessions over SSH") < 0, "In use and SSH only when they apply");

  window.__cusState = Object.assign({}, window.__cusState, { mode: "3p" });
  panel = await open();
  ok(/not available in 3P mode/.test(rowOf(panel, "Cloud tasks").textContent) && rowOf(panel, "Cloud tasks").querySelector(".cdbx-cus-st").textContent === "Not used",
     "3P mode: cloud tasks are not used");

  fakeReset({ kind: "cu" }, { ok: true, results: [] });
  panel = await open();
  btn(panel, "Reset this page").click();
  await sleep(60);
  ok(window.__resetCalls[0] === "preview:cu", "Reset this page asks for the cu preview: " + window.__resetCalls.join(","));
  realReset();
  window.__cusState = realCus;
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
// "Escape stops Computer Use": one setting, two rows - Community (its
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
  ok(!!row && row.querySelector(".cdbx-title-t").textContent === "Escape stops Computer Use", "Computer Use page: the Escape row is there, same title");
  ok(!!sw && sw.getAttribute("aria-checked") === "false" && rowState(row) === "Off", "  off by default");
  ok(row.querySelector(".cdbx-one").textContent.indexOf("Press Escape anywhere to stop Claude while it uses the computer.") === 0 && !row.querySelector(".cdbx-caution").textContent,
     "  one approved sentence and no caution");
  ok(!!sw && sw.closest("[data-cdbx-section]") && sw.closest("[data-cdbx-section]").getAttribute("data-cdbx-section") === "options" &&
     before(cu.querySelector(ASK_SW), sw) && before(sw, cu.querySelector(BG_SW)),
     "  under Computer Use -> Options, after the ask switch and before the background display");
  const det = row && row.querySelector(".cdbx-foldbody").textContent;
  ok(/applies from the next Computer Use task/.test(det) && /X11, Hyprland 0\.55 or newer/.test(det) && /KDE Plasma \(Wayland\)While Claude is working/.test(det) &&
     /keyboard_grouping none/.test(det) && /GNOME and other desktopsNot available/.test(det) && /Switched offAnthropic's behavior/.test(det), "  Details say what Escape does per desktop");
  if (sw) { sw.click(); await sleep(60); }
  ok(JSON.stringify(window.__cuEscCalls) === "[true]" && sw.getAttribute("aria-checked") === "true", "  clicking it calls cuEscSet(true)");
  let cf = await open(featuresItem);
  let csw = cf.querySelector(ESC_SW);
  ok(!!csw && csw.getAttribute("aria-checked") === "true", "Community shows the flip made on the Computer Use page");
  if (csw) { csw.click(); await sleep(60); }
  cu = await open(cuItem);
  sw = cu.querySelector(ESC_SW);
  ok(JSON.stringify(window.__cuEscCalls) === "[true,false]" && !!sw && sw.getAttribute("aria-checked") === "false", "and the Computer Use page shows the flip made on Community");
  window.__cuEscState = { ok: true, enabled: true, lockedByJsonc: true };
  cu = await open(cuItem);
  sw = cu.querySelector(ESC_SW);
  ok(!!sw && sw.disabled && /Set in your overrides file/.test(sw.closest(".cdbx-row").textContent), "a .jsonc value locks it on the Computer Use page too");
  window.__cuEscState = { ok: false, error: "Escape stops Computer Use is Linux only" };
  cu = await open(cuItem);
  ok(cu.querySelector(ESC_SW).closest(".cdbx-row").hidden && !cu.querySelector(ASK_SW).closest(".cdbx-row").hidden, "a 'Linux only' answer hides only this row on the Computer Use page");
  window.__cuEscState = undefined;
  window.__cuEscCalls = [];
}

// "Use wlroots-bridge on other Wayland compositors" (#400): off by default, the
// restriction note on the row, a restart note after a flip, a session note
// where the switch can never apply, the .jsonc lock and win32.
async function cuWlrRow(cuItem) {
  const SW = '.cdbx-switch[aria-label="use wlroots-bridge on other Wayland compositors"]';
  const open = async function () { document.getElementById("row-account").click(); await sleep(20); cuItem.click(); await sleep(150); return document.querySelector(".cdbx-panel"); };
  const state = rowState;
  window.__cuWlrState = undefined;
  window.__cuWlrCalls = [];
  let cu = await open();
  let sw = cu.querySelector(SW);
  let row = sw && sw.closest(".cdbx-row");
  ok(!!row && row.querySelector(".cdbx-title-t").textContent === "Use wlroots-bridge on other Wayland compositors" &&
     !!sw.closest('[data-cdbx-section="options"]'), "wlroots switch: a row under Computer Use -> Options");
  if (!row) return;
  ok(sw.getAttribute("aria-checked") === "false" && state(row) === "Off" && !sw.disabled, "  off by default");
  ok(row.querySelector(".cdbx-one").textContent.indexOf("Tries a direct way to control the screen on lesser-known Wayland desktops such as labwc.") === 0 &&
     /other than sway, Hyprland, niri and Umbriel that offer the wlroots protocols/.test(row.textContent) && /not used on GNOME or KDE/.test(row.textContent) &&
     row.querySelector(".cdbx-tag").textContent === "Restart", "  says whom it is for and that it needs a restart");
  const lim = row.querySelector("[data-cdbx-wlr-limits]");
  ok(!!lim && /screenshots are not filtered by app/.test(lim.textContent) && /clicks are not checked against the window under them/.test(lim.textContent) &&
     /no Escape stop key/.test(lim.textContent) && /Cloud Cowork and Dispatch are offered the computer tools on this session too/.test(lim.textContent),
     "  the row states what such a session does not get");
  ok(row.querySelector("[data-cdbx-wlr-session]").hidden, "  no session note where the switch applies");
  const owed = function () { return /Use wlroots-bridge/.test(noticeText(cu, "restart")); };
  ok(!owed(), "  no restart owed before a change");
  sw.click(); await sleep(60);
  ok(JSON.stringify(window.__cuWlrCalls) === "[true]" && sw.getAttribute("aria-checked") === "true" && state(row) === "On after a restart" &&
     owed() && !btn(cu, "Restart now").hidden, "  on: cuWlrSet(true), a restart is pending: " + state(row));
  // "This desktop" speaks about the switch: every write reads the status again,
  // without Re-check.
  const realStatus = window.__cusState;
  const realSet = window.cdbExtra.cuWlrSet;
  const HINT = "wlroots-bridge can serve this session: switch it on under Options, then restart Claude";
  const PENDING = "The switch is now on - restart Claude to apply it";
  const desktop = function (fact) {
    window.__cusState = Object.assign({}, realStatus, { rows: Object.assign({}, realStatus.rows, { desktop: { status: "na", fact: fact, note: "" } }) });
  };
  const fact = function (panel) { const n = panel.querySelector('[data-cus="desktop"] .cdbx-one'); return n ? n.textContent.replace(/Details$/, "") : ""; };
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
  ok(!note.hidden && note.textContent === "On this session (KDE Wayland) this switch has no effect: it is only for Wayland sessions other than GNOME and KDE where none of sway, Hyprland, niri or Umbriel was recognised and no background display is set. Your choice is kept." &&
     sw.getAttribute("aria-checked") === "true" && !sw.disabled, "  a session it never applies to: says so, the stored value stays and can be changed");
  sw.click(); await sleep(60);
  ok(!/after a restart$/.test(state(row)) && !/Use wlroots-bridge/.test(noticeText(cu, "restart")), "  there no restart is asked for");
  // The state line never promises use where the note says the switch has no effect.
  const OFF = "Off";
  const UNUSED = "On - not used on this desktop";
  const USED = "On - used where it can serve the session";
  const UNUSED_OFF = "Off - not used on this desktop";
  const lostFacts = { session: "sway Wayland", eligible: false, lost: { desk: "sway", name: "SWAYSOCK" } };
  for (const c of [
    ["lost state, on", Object.assign({ enabled: true, setting: true }, lostFacts), UNUSED, UNUSED_OFF],
    ["lost state, off", Object.assign({ enabled: false, setting: false }, lostFacts), UNUSED_OFF, UNUSED],
    ["GNOME, on", { enabled: true, setting: true, eligible: false, session: "GNOME Wayland" }, UNUSED, UNUSED_OFF],
    ["eligible, on", { enabled: true, setting: true, eligible: true, session: "labwc Wayland" }, USED, "Off after a restart"],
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
  ok(!lostNote.hidden && lostNote.textContent === "On this session (Hyprland Wayland) this switch has no effect: the desktop is named Hyprland, but HYPRLAND_INSTANCE_SIGNATURE is not set in Claude's environment. Start Claude from inside the Hyprland session; on another compositor, the desktop has to carry its own name. Your choice is kept.",
     "  a sway / Hyprland name without its variable: the specific reason: " + lostNote.textContent);
  const lostRow = lostNote.closest(".cdbx-row");
  ok(lostRow.querySelector(".cdbx-caution").textContent.indexOf("HYPRLAND_INSTANCE_SIGNATURE is not set: start Claude from inside the Hyprland session.") === 0,
     "  and the next step is visible on the row");
  window.__cuWlrState = { ok: true, enabled: true, lockedByJsonc: true, setting: true, eligible: true, session: "labwc Wayland" };
  cu = await open();
  sw = cu.querySelector(SW);
  ok(sw.disabled && /Set in your overrides file/.test(sw.closest(".cdbx-row").textContent), "  a .jsonc value locks the row");
  window.__cuWlrState = { ok: true, enabled: false, lockedByJsonc: true, setting: false, eligible: true, session: "labwc Wayland",
    broken: "claude-desktop-extra.jsonc cannot be parsed (boom) - the switch is off until it is fixed" };
  cu = await open();
  sw = cu.querySelector(SW);
  ok(sw.disabled && state(sw.closest(".cdbx-row")) === "Off - claude-desktop-extra.jsonc cannot be parsed (boom) - the switch is off until it is fixed",
     "  a .jsonc that does not parse: locked, and says so: " + state(sw.closest(".cdbx-row")));
  window.__cuWlrState = { ok: false, error: "the wlroots-bridge switch is Linux only" };
  cu = await open();
  ok(cu.querySelector(SW).closest(".cdbx-row").hidden, "  'Linux only': no row");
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
  const anthropicRow = function (panel) { return flagRow(panel, ID); };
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
    ok(cu.querySelector(".cdbx-head h1").textContent === "Computer Use" && cu.querySelectorAll('[data-cdbx-section="options"] .cdbx-row:not([hidden]) .cdbx-switch').length === 7,
       "  seven switches under Options with it");
    ok(!!row.closest('[data-cdbx-section="options"]') && before(cu.querySelector(AX_SW), sw) && before(cu.querySelector(BG_SW), sw),
       "  inside Options, after our own switches");
    ok(row.querySelector(".cdbx-title-t").textContent === "Drawn cursor in the glow" &&
       Array.from(row.querySelectorAll(".cdbx-tag")).map(function (n) { return n.textContent; }).join("|") === "Anthropic flag|Restart", "  titled, tagged as Anthropic's flag");
    const notes = row.querySelector(".cdbx-one").textContent + " " + row.querySelector(".cdbx-foldbody").textContent;
    ok(/flag 1916550538, not a switch of this package/.test(notes) && /Shows an arrow that moves to each spot before Claude clicks, about half a second per click/.test(notes) &&
       /Clear removes your change/.test(notes), "  says what it is and does");
    ok(/You see it wherever the glow is shown\. There is none on a background display, on X11 without a compositing manager, or with the glow off/.test(notes) &&
       /jumps at once when nobody is at the computer/.test(notes), "  says where it has an effect and where none");
    ok(!/\u2014/.test(row.textContent), "  no U+2014 dash");
    ok(sw.getAttribute("aria-checked") === "false" && rowState(row) === "Off for your account" && row.querySelector(".cdbx-clear").hidden,
       "  follows Anthropic by default: off for your account, no override, no clear button: " + rowState(row));
    ok(row.querySelector("[data-cdbx-flag-session]").hidden, "  no session note on an X11 session");

    // --- write through it: same channel, same payload as the Anthropic page
    sw.click();
    await sleep(60);
    ok(calls.join("|") === "set:" + ID + ":boolean:true" && sw.getAttribute("aria-checked") === "true", "  clicking forces it on: flagsSet(id, true): " + calls.join("|"));
    ok(rowState(row) === "On after a restart" && /Now: your override \(true\), applies after a restart \(off right now\)/.test(row.textContent) && !row.querySelector(".cdbx-clear").hidden, "  state shows a restart owed, Details the override and the running app, clear appears: " + rowState(row));
    ok(/Drawn cursor in the glow/.test(noticeText(cu, "restart")) && !btn(cu, "Restart now").hidden, "  Restart now is offered after a change");

    // the Anthropic page shows it
    let fl = await open(flagsItem);
    let arow = await anthropicRow(fl);
    ok(!!arow && arow.querySelector(".cdbx-switch").getAttribute("aria-checked") === "true" && /your override \(true\), applies after a restart \(off right now\)/.test(arow.querySelector(".cdbx-st").textContent) && !!arow.querySelector(".cdbx-clear"),
       "the Anthropic page shows the override made on the Computer Use page, with the restart tail");

    // --- forced off from the Computer Use page
    cu = await open(cuItem);
    sw = cu.querySelector(SW);
    ok(!!sw && sw.getAttribute("aria-checked") === "true", "the Computer Use page shows the saved override when drawn again");
    sw.click();
    await sleep(60);
    ok(calls[calls.length - 1] === "set:" + ID + ":boolean:false" && sw.getAttribute("aria-checked") === "false" &&
       rowState(sw.closest(".cdbx-row")) === "Off - your override (false)", "  clicking again forces it off (running app off too, so no tail): flagsSet(id, false)");
    fl = await open(flagsItem);
    arow = await anthropicRow(fl);
    ok(!!arow && arow.querySelector(".cdbx-switch").getAttribute("aria-checked") === "false" && /your override \(false\)/.test(arow.querySelector(".cdbx-st").textContent),
       "the Anthropic page shows the forced-off state");

    // --- clear removes the key; the account's value is back on both pages
    st.server[ID] = { on: true, value: true };
    cu = await open(cuItem);
    sw = cu.querySelector(SW);
    row = sw.closest(".cdbx-row");
    const clear = row.querySelector(".cdbx-clear");
    ok(!clear.hidden && sw.getAttribute("aria-checked") === "false", "a forced-off flag over an account that serves it on: off, clear offered");
    clear.click();
    await sleep(60);
    ok(calls[calls.length - 1] === "unset:" + ID + ":1" && !(ID in st.overridesJson), "  clear calls flagsUnset(id) and the key is gone: " + calls[calls.length - 1]);
    ok(sw.getAttribute("aria-checked") === "false" || sw.getAttribute("aria-checked") === "true", "  switch still there");
    st.effective[ID] = { on: true, value: true };
    cu = await open(cuItem);
    sw = cu.querySelector(SW);
    row = sw.closest(".cdbx-row");
    ok(sw.getAttribute("aria-checked") === "true" && rowState(row) === "On for your account" && row.querySelector(".cdbx-clear").hidden,
       "after a re-draw it follows Anthropic again: on for your account, no clear");
    fl = await open(flagsItem);
    arow = await anthropicRow(fl);
    ok(!!arow && arow.querySelector(".cdbx-switch").getAttribute("aria-checked") === "true" && /on for your account/.test(arow.querySelector(".cdbx-st").textContent) && !arow.querySelector(".cdbx-clear"),
       "the Anthropic page agrees");

    // --- an override made on the Anthropic page shows on the Computer Use page
    arow.querySelector(".cdbx-switch").click();
    await sleep(60);
    ok(calls[calls.length - 1] === "set:" + ID + ":boolean:false", "the Anthropic page writes through the same channel and payload shape: " + calls[calls.length - 1]);
    cu = await open(cuItem);
    sw = cu.querySelector(SW);
    ok(!!sw && sw.getAttribute("aria-checked") === "false" && /Now: your override \(false\)/.test(sw.closest(".cdbx-row").textContent) && !sw.closest(".cdbx-row").querySelector(".cdbx-clear").hidden,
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
      const shown = running === saved ? (saved ? "On" : "Off") + " - your override (" + saved + ")" : (saved ? "On" : "Off") + " after a restart";
      ok(w.getAttribute("aria-checked") === String(saved) && rowState(r) === shown && r.textContent.indexOf("Now: your override (" + saved + ")" + tail) >= 0,
         label + ": Computer Use row shows the saved override and the tail: " + rowState(r));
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
         /Now: (on|off) for your account/.test(w.closest(".cdbx-row").textContent), label + ": clear drops the key and shows the account value");
      // Anthropic page: same
      st.overridesJson[ID] = saved;
      st.effective[ID] = { on: running, value: running };
      let f = await open(flagsItem);
      let a = await anthropicRow(f);
      ok(a.querySelector(".cdbx-switch").getAttribute("aria-checked") === String(saved) && a.querySelector(".cdbx-st").textContent === want.replace(/^(on|off) - /, ""),
         label + ": Anthropic page shows the saved override and the tail: " + a.querySelector(".cdbx-st").textContent);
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
    ok(cu.querySelector(SW).getAttribute("aria-checked") === "true" && rowState(cu.querySelector(SW).closest(".cdbx-row")) === "On - your override (true)",
       "store not loaded: the switch shows the override, plain wording");
    delete st.overridesJson[ID];
    st.server[ID] = { on: false, value: false };
    st.effective[ID] = { on: false, value: false };

    // --- a hand-edited .jsonc locks it
    st.overridesJsonc[ID] = true;
    cu = await open(cuItem);
    sw = cu.querySelector(SW);
    ok(!!sw && sw.disabled && /Set in your overrides file/.test(sw.closest(".cdbx-row").textContent), "a flag set in the .jsonc locks the switch");
    delete st.overridesJsonc[ID];

    cu = await open(cuItem);
    await keepsFocus("Drawn cursor", function () { return cu.querySelector(SW); }, "flagsSet");
    delete st.overridesJson[ID];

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
    ok(!sn.hidden && /^This session \(KDE Wayland\) shows no drawn cursor: the KDE bridge draws its own glow, without one\.$/.test(sn.textContent) && !!cu.querySelector(SW),
       "KDE Wayland: the row stays and says its bridge's own glow has none: " + sn.textContent);
    ok(row.querySelector(".cdbx-caution").textContent.indexOf("No drawn cursor here: KDE draws its own glow.") === 0, "and the visible caution says so");
    window.__cusState = Object.assign({}, realCus, { screenshots: { session: "sway (Wayland)", glow: "none" } });
    cu = await open(cuItem);
    sn = cu.querySelector(SW).closest(".cdbx-row").querySelector("[data-cdbx-flag-session]");
    ok(!sn.hidden && /^This session \(sway \(Wayland\)\) shows no drawn cursor: no glow is drawn here\.$/.test(sn.textContent),
       "a Wayland row without the overlay says no glow is drawn: " + sn.textContent);
    window.__cusState = Object.assign({}, realCus, { screenshots: { session: "sway (Wayland)", glow: "overlay" } });
    cu = await open(cuItem);
    sn = cu.querySelector(SW).closest(".cdbx-row").querySelector("[data-cdbx-flag-session]");
    ok(sn.hidden, "a Wayland row whose bridge draws the overlay: no note");
    window.__cusState = Object.assign({}, realCus, { screenshots: { session: "KDE Wayland", kwin: true, glow: "overlay" } });
    cu = await open(cuItem);
    sn = cu.querySelector(SW).closest(".cdbx-row").querySelector("[data-cdbx-flag-session]");
    ok(sn.hidden, "KDE Wayland whose bridge hands the glow to the overlay: no note");

    // --- the build does not know the flag: no row
    catalog = [{ id: "1001", note: "x", valueFlag: false, warn: "" }];
    cu = await open(cuItem);
    ok(cu.querySelector(SW).closest(".cdbx-row").hidden && !!cu.querySelector(AX_SW), "a catalog without the flag leaves no row");
    catalog = [{ id: ID, note: "n", valueFlag: false, warn: "" }];
    window.cdbExtra.flagsRead = function () { return Promise.resolve({ ok: false, error: "Linux only" }); };
    cu = await open(cuItem);
    ok(cu.querySelector(SW).closest(".cdbx-row").hidden && !!cu.querySelector(AX_SW), "a 'Linux only' answer removes only this row");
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
  const hid = function (n) { return !n || n.hidden; };
  let sw, row;
  const grab = function (panel) { sw = panel.querySelector(SW); row = sw && sw.closest(".cdbx-row"); };
  // The full state line is the last paragraph of the Details; the visible state
  // is the short form of it.
  const line = function () {
    const p = Array.from(row.querySelectorAll(".cdbx-foldbody p")).pop();
    return p && /^Now: /.test(p.textContent) ? p.textContent.slice(5) : rowState(row);
  };
  const clear = function () { return row.querySelector(".cdbx-clear"); };
  const owed = function () { return /Computer Use in Code sessions/.test(noticeText(row.closest(".cdbx-panel"), "restart")); };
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
    ok(first === row && row.querySelector(".cdbx-title-t").textContent === "Computer Use in Code sessions" && row.querySelector(".cdbx-tag").textContent === "Restart",
       "  the first Options row, titled and tagged Restart");
    const notes = row.querySelector(".cdbx-one").textContent + " " + row.querySelector(".cdbx-foldbody").textContent;
    ok(/Lets Code sessions use the computer where Anthropic allows it only in chats/.test(notes) && /"Computer use is not available here right now\. The user's organization may have turned it off/.test(notes), "  says what it does and quotes the refusal");
    ok(/two Anthropic flags: 2461748452 .* and 3676943315 /.test(notes) && /Off follows Anthropic/.test(notes), "  names both flags");
    ok(row.querySelector(".cdbx-caution").textContent.indexOf("While Ask is off, a session can control every app.") === 0, "  the caution is visible before switching");
    ok(/can see the screen and control the apps you approve - or every app, while Ask before Computer Use controls an app is off/.test(notes) &&
       /organization's Computer use setting, the managed computerUseEnabled setting and your approval still apply/.test(notes), "  the security meaning and what still applies");
    ok(/also applies to sessions that are already open/.test(notes) && /reads its flags when it starts/.test(notes), "  when it applies");
    ok(!/\u2014/.test(row.textContent), "  no U+2014 dash");

    // --- every state: what it shows, nothing written on open, what one click writes
    for (const [label, state, want, on, enabled, clr, rst, wrote] of cases) {
      reset(copy(state));
      const jsoncBefore = JSON.stringify(st.jsonc);
      grab(await open());
      ok(line() === want && checked() === on, label + ": " + line());
      ok(rowState(row).indexOf(rst ? (on ? "On" : "Off") + " after a restart" : on ? "On" : "Off") === 0, "  visible state: " + rowState(row));
      ok(sw.disabled === !enabled && !hid(clear()) === clr && owed() === rst,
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
    ok(checked() && !sw.disabled && line() === "on - your override forces both flags on. Not applied yet, still off right now" && owed() &&
       /is on - saved, restart to apply it now/.test(toastText()), "switched on: " + line() + " / " + toastText());
    const arow = await flagRow(await open(flagsItem), A);
    ok(!!arow && arow.querySelector(".cdbx-switch").getAttribute("aria-checked") === "true" && /your override \(true\)/.test(arow.querySelector(".cdbx-st").textContent),
       "  the Anthropic page shows the override");
    grab(await open());
    sw.click();
    await sleep(20);
    ok(!checked() && line() === FOLLOW && !Object.keys(st.json).length && /follow Anthropic again/.test(toastText()), "switched off: both overrides gone: " + line());
    await keepsFocus("Computer Use in Code sessions", function () { return sw; }, "flagsSet", 2);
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
    ok((await open()).querySelector(SW).closest(".cdbx-row").hidden, "a catalog without one of the flags leaves no row");
    catalog = cat([A, B]);
    readFails = "Linux only";
    ok((await open()).querySelector(SW).closest(".cdbx-row").hidden, "a 'Linux only' answer leaves no row");
    readFails = "store broke";
    grab(await open());
    ok(!!sw && sw.disabled && rowState(row) === "Unavailable: store broke", "another failure is shown and locks the switch");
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
    const nextRow = row.nextElementSibling;
    ok(!!row.closest('[data-cdbx-section="options"]') && before(cu.querySelector(AX_SW), sw) && before(sw, drawn) && !!nextRow && nextRow.contains(drawn),
       "  inside Options, directly above the drawn-cursor row");
    ok(row.querySelector(".cdbx-title-t").textContent === "Show the glow while Claude uses the computer", "  titled: " + row.querySelector(".cdbx-title-t").textContent);
    const note = row.querySelector(".cdbx-foldbody").textContent;
    ok(/Off means you get no visible sign on the screen that Claude is working; Computer Use itself works the same/.test(note) && /applies from the next Computer Use task/.test(note) &&
       /sway, Hyprland, niri, Umbriel, other compositors served by wlroots-bridge, KDE Plasma and GNOME \(Wayland\) show it when the bundled bridge can draw it/.test(note) &&
       /A KDE bridge without the glow overlay keeps drawing its own glow/.test(note) && /drawn cursor below needs the glow/.test(note), "  says what off does, when it applies, and the older-KDE-bridge exception");
    ok(!/\u2014/.test(row.textContent), "  no U+2014 dash");
    ok(sw.getAttribute("aria-checked") === "true" && rowState(row) === "On",
       "  on by default: " + rowState(row));
    const gs = row.querySelector("[data-cdbx-glow-session]");
    ok(!!gs && !gs.hidden && /^On this session \(GNOME X11\) Anthropic's own glow is shown/.test(gs.textContent), "  X11 session line: " + (gs && gs.textContent));
    ok(drawn.closest(".cdbx-row").querySelector("[data-cdbx-flag-session]").hidden, "  glow on, X11: the drawn-cursor row has no note");
    sw.click();
    await sleep(60);
    ok(JSON.stringify(window.__cuGlowSets) === "[false]" && sw.getAttribute("aria-checked") === "false" && rowState(row) === "Off",
       "  clicking it writes false: " + JSON.stringify(window.__cuGlowSets));
    ok(/No glow from the next Computer Use task/.test(toastText()), "  with its toast: " + toastText());
    const dn = drawn.closest(".cdbx-row").querySelector("[data-cdbx-flag-session]");
    ok(!dn.hidden && /^The drawn cursor needs the glow, which is off/.test(dn.textContent), "  the drawn-cursor row now says it needs the glow: " + dn.textContent);
    sw.click();
    await sleep(60);
    ok(dn.hidden && sw.getAttribute("aria-checked") === "true", "  back on: the note goes away");
    // Drawn again with the glow off (read from main): the note is there at once.
    window.__cuGlowState = { ok: true, enabled: false, lockedByJsonc: null };
    cu = await open();
    ok(!cu.querySelector(DSW).closest(".cdbx-row").querySelector("[data-cdbx-flag-session]").hidden, "  off from main: the drawn-cursor note shows when drawn");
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
      ok(!n.hidden && re.test(n.textContent), "  session line (" + facts.glow + "): " + n.textContent);
    }
    window.__cusState = Object.assign({}, realCus, { screenshots: { session: "sway (Wayland)", glow: "unknown" } });
    cu = await open();
    ok(cu.querySelector(GSW).closest(".cdbx-row").querySelector("[data-cdbx-glow-session]").hidden, "  unknown: no session line");
    // Locked by the .jsonc, and the win32 refusal.
    window.__cuGlowState = { ok: true, enabled: false, lockedByJsonc: true };
    cu = await open();
    sw = cu.querySelector(GSW);
    ok(!!sw && sw.getAttribute("aria-checked") === "false" && /Set in your overrides file/.test(sw.closest(".cdbx-row").textContent), "  a .jsonc false locks it off and says where");
    window.__cuGlowState = { ok: false, error: "the Computer Use glow switch is Linux only" };
    cu = await open();
    ok(cu.querySelector(GSW).closest(".cdbx-row").hidden && !!cu.querySelector(AX_SW), "  a Linux-only refusal hides only this row");
  } finally {
    window.cdbExtra.flagsCatalog = real.flagsCatalog;
    window.cdbExtra.flagsRead = real.flagsRead;
    window.__cuGlowState = { ok: true, enabled: true, lockedByJsonc: null };
    window.__cusState = realCus;
  }
}

// Cowork (Linux): two outcomes, one "Set up" button or one command, the rest by
// hand in a folded section. Main says the state (the setup field of cdb-cu-status:read).
async function coworkPage(coworkItem) {
  const CLOUD = "Cloud tasks can use this computer", VM = "Tasks can run in a VM on this computer", SETUP = "Set up Cowork on this computer";
  const PK_EN = window.__cusPkEnable, PK_DIS = window.__cusPkDisable, KPK_EN = window.__cusKvmPkEnable, KPK_DIS = window.__cusKvmPkDisable;
  const off = function (act, why) { return Object.assign({}, act, { disabled: why }); };
  const NO_EN = "Already enabled - the rule link is installed", NO_DIS = "Nothing to remove - no rule link from this package is installed";
  const H = "/usr/lib/claude-desktop/resources/linux-udev/cdb-cowork-access";
  const real = { read: window.cdbExtra.cuStatusRead, setup: window.cdbExtra.cuStatusSetup, state: window.__cusState };
  let panel = null;
  const toastText = function () { const t = document.querySelector(".cdbx-toast"); return t ? t.textContent : ""; };
  const pres = function (root) { return Array.from(root.querySelectorAll(".cdbx-cubg-pre")).map(function (p) { return p.textContent; }); };
  const one = function (title) { const r = rowOf(panel, title); if (!r) return null; const c = r.querySelector(".cdbx-one").cloneNode(true); c.querySelectorAll(".cdbx-more").forEach(function (m) { m.remove(); }); return c.textContent.trim(); };
  const pill = function (title) { const r = rowOf(panel, title), p = r && r.querySelector(".cdbx-cus-st"); return p ? p.textContent : ""; };
  const shows = function (title, word, text, what) { ok(pill(title) === word && one(title) === text, (what || title) + ": " + pill(title) + " - " + one(title)); };
  const hidden = function (b) { return !b || b.hidden; };
  const headRestart = function () { return Array.from(panel.querySelectorAll(".cdbx-head button")).find(function (b) { return b.textContent === "Restart now"; }); };
  function row(status, fact) { return { status: status, fact: fact, note: "n" }; }
  // What main answers for a state; over: what differs from "both missing".
  function state(over, rows, actions, mode) {
    return { ok: true, mode: mode || "1p",
      rows: Object.assign({ desktop: row("ok", "X11"), tpm: row("action", "present, no access for this user (root:tss 660)"), cloud: row("action", "device keyless (no reason given) - TPM not accessible, see above"),
        kvm: row("action", "no permission (root:kvm 660)"), vsock: row("action", "no permission (root:kvm 660)"), vmTools: row("ok", "QEMU, OVMF and virtiofsd found"), vm: row("na", "not running") }, rows),
      actions: Object.assign({ tpmEnable: PK_EN, tpmDisable: off(PK_DIS, NO_DIS), kvmEnable: KPK_EN, kvmDisable: off(KPK_DIS, NO_DIS), restart: false, vmRestart: false, tssCommand: null, kvmGroupCommand: null, vsockCommand: null }, actions),
      setup: Object.assign({ cloud: "needs", vm: "needs", parts: ["tpm", "kvm"], kind: "button", via: "combined", why: null, where: "here", command: "/usr/bin/pkexec " + H + " enable tpm kvm",
        group: null, modprobe: null, missing: [], packages: null, restart: { cloud: false, vm: false },
        manual: { sudo: "sudo " + H + " enable tpm kvm", tpm: "printf tpm-rule | sudo tee x", kvm: "printf kvm-rule | sudo tee y", nixos: "tpmAccess.enable = true;\nkvmAccess.enable = true;" } }, over) };
  }
  async function open(st) {
    if (st) window.__cusState = st;
    document.getElementById("row-account").click();
    await sleep(20);
    coworkItem.click();
    await sleep(60);
    panel = document.querySelector(".cdbx-panel");
    return panel;
  }
  const NONE = { parts: [], kind: null, via: null, command: null };
  const DONE = { tpmEnable: off(PK_EN, NO_EN), tpmDisable: PK_DIS, kvmEnable: off(KPK_EN, NO_EN), kvmDisable: KPK_DIS };
  window.__cusCalls = { read: 0, enable: 0, disable: 0, reset: 0, kvmEnable: 0, kvmDisable: 0 };
  let setups = [], answer = null;
  window.cdbExtra.cuStatusSetup = function () { setups.push(arguments.length); return Promise.resolve(answer); };
  try {
    // --- needs setup: the state the budget is for
    await open(state());
    if (!(await frameContract("Cowork (Linux)", []))) return;
    ok(window.__cusCalls.read === 1, "opening the page reads the status once: " + window.__cusCalls.read);
    shows(CLOUD, "Needs setup", "Cloud tasks can work with your files, but need one permission to use the screen, mouse and keyboard.");
    shows(VM, "Needs setup", "Claude has no permission yet to start a virtual machine.");
    ok(one(SETUP) === "You choose what to allow, then enter your password once." && !!btn(rowOf(panel, SETUP), "Set up"), "one Set up button: " + one(SETUP));
    ok(Array.from(panel.querySelectorAll("button.cdbx-btn")).filter(function (b) { return b.checkVisibility(); }).map(function (b) { return b.textContent; }).join("|") === "Re-check|Set up",
       "and no other button but Re-check in view");
    textBudget(panel, "Cowork needs setup", 130);
    keyboardContract(panel, "Cowork (Linux)");
    ok(sect(panel, "manual").open === false && sect(panel, "setup").open === true, "Manual setup and details is folded");
    ok(pres(rowOf(panel, SETUP)).join() === "/usr/bin/pkexec " + H + " enable tpm kvm", "the exact command is in Details before anything runs");
    ok(/files and commands/i.test(rowOf(panel, CLOUD).querySelector(".cdbx-foldbody").textContent) && /threads/.test(rowOf(panel, CLOUD).textContent) && /linked to this computer again/.test(rowOf(panel, CLOUD).textContent),
       "Details of the cloud row: what works without it, relinking chats, threads");
    ok(panel.querySelector(".cdbx-foot").textContent.indexOf("This page saves no settings, so there is nothing to reset. System permissions are undone under Manual setup and details.") === 0 &&
       !btn(panel, "Reset this page"), "the footer says that nothing is saved here");
    ok(!panel.querySelector(".cdbx-switch") && hidden(headRestart()) && !noticeText(panel, "restart"), "no switch, no restart owed");

    // --- the manual part
    const manual = sect(panel, "manual");
    ok(Array.from(manual.querySelectorAll(".cdbx-title-t")).map(function (n) { return n.textContent; }).join("|") ===
       "Device key (TPM)|Cloud Cowork and Dispatch|KVM (/dev/kvm)|VM socket (/dev/vhost-vsock)|QEMU, OVMF and virtiofsd|Local VM|TPM access|VM access (KVM)|Remote login, or no logind|Packages for the VM|AppImage, or no password window|NixOS|Containers and sandboxes|How Cowork chooses where a task runs|Full report for an issue",
       "today's six rows, then by hand, by distribution, and more: " + manual.querySelectorAll(".cdbx-row").length);
    ok(pill("Device key (TPM)") === "Needs action" && rowState(rowOf(panel, "Device key (TPM)")) === "present, no access for this user (root:tss 660)" && pill("Local VM") === "Not running", "the six rows carry main's status and fact");
    ok(!!btn(manual, "Enable TPM access") && !!btn(manual, "Enable KVM access") && !btn(manual, "Disable TPM access") && !btn(manual, "Disable KVM access"), "nothing enabled: no undo button");
    const td = rowOf(panel, "TPM access").querySelector(".cdbx-foldbody"), kd = rowOf(panel, "VM access (KVM)").querySelector(".cdbx-foldbody");
    ok(/active local seat/.test(td.textContent) && /never to \/dev\/tpm0/.test(td.textContent) && /clearing it, which destroys keys sealed in it/.test(td.textContent) && /dictionary-attack lockout/.test(td.textContent) &&
       /set a lockout password and keep it safe: sudo tpm2_changeauth -c lockout YOUR_PASSWORD\. Do not set an owner password for this/.test(td.textContent) && !/-c owner/.test(td.textContent), "TPM access: the full risk text and the lockout advice");
    ok([PK_EN.command, PK_EN.link + " -> " + PK_EN.target, PK_EN.rule, PK_EN.apply, PK_DIS.command, PK_EN.undoManual].every(function (c) { return pres(td).indexOf(c) >= 0; }), "  the command, the link, the rule, the reload, the undo, all to copy");
    ok(/only to \/dev\/kvm and \/dev\/vhost-vsock/.test(kd.textContent) && /It does not give root access/.test(kd.textContent) &&
       [KPK_EN.command, KPK_EN.link + " -> " + KPK_EN.target, KPK_EN.rule, KPK_EN.mlink + " -> " + KPK_EN.mtarget, KPK_EN.apply, KPK_DIS.command, KPK_EN.undoManual].every(function (c) { return pres(kd).indexOf(c) >= 0; }) &&
       /restart it afterwards/.test(kd.textContent), "VM access: its risk text, both links and the same commands");
    for (const [d, n] of [[td, "TPM"], [kd, "VM"]]) {
      ok(/The commands remove the rule and end the access at once\. The last one, setfacl -b, removes every extra access entry \(ACL\) on the device, also one that another rule or you set\. A rule that still applies gives its access back at the next event of the device\. If setfacl is not installed, install the acl package and run the last line again, or restart the computer\./.test(d.textContent), n + " access: what the commands by hand take away is next to them");
    }
    ok(pres(rowOf(panel, "AppImage, or no password window")).join("|") === "sudo " + H + " enable tpm kvm|printf tpm-rule | sudo tee x|printf kvm-rule | sudo tee y" &&
       pres(rowOf(panel, "NixOS")).join() === "tpmAccess.enable = true;\nkvmAccess.enable = true;", "the terminal commands are main's");
    ok(pres(rowOf(panel, "Full report for an issue")).join() === "claude-desktop --diagnose", "claude-desktop --diagnose, to copy");
    const how = rowOf(panel, "How Cowork chooses where a task runs");
    ok(Array.from(how.querySelectorAll("dt")).map(function (n) { return n.textContent; }).join("|") === "Cloud|Local|Which one is it?|Switching|Organization admins" &&
       Array.from(how.querySelectorAll("a")).map(function (a) { return a.getAttribute("href") + a.target + a.rel; }).join(" ") ===
       ["https://claude.ai/admin-settings/cowork", "https://claude.ai/admin-settings/capabilities", "https://github.com/patrickjaja/claude-desktop-extra/blob/master/docs/cowork.md#how-cowork-chooses-cloud-or-local"].map(function (u) { return u + "_blanknoopener noreferrer"; }).join(" "),
       "how Cowork chooses: five answers and three fixed links");
    ok(!/\u2014/.test(panel.textContent), "no em-dash on the page");

    // --- search
    await type("ovmf");
    ok(shownRows(panel).indexOf("QEMU, OVMF and virtiofsd") >= 0 && sect(panel, "manual").open && shownRows(panel).indexOf(SETUP) < 0, "search opens the folded section at its hits: " + shownRows(panel).join("|"));
    await type("");
    ok(!sect(panel, "manual").open, "and folds it again");

    // --- Set up: no argument, everything waits, one read after it
    answer = { ok: true, code: "done", error: null, command: null, parts: [{ part: "tpm", result: "done", exit: 0, line: "cdb-tpm-access: enabled (a -> b)", access: true }, { part: "kvm", result: "done", exit: 0, line: "cdb-kvm-access: enabled (c -> d)", access: true }] };
    let finish = null;
    window.cdbExtra.cuStatusSetup = function () { setups.push(arguments.length); return new Promise(function (res) { finish = function () { res(answer); }; }); };
    window.__cusCalls.read = 0;
    btn(panel, "Set up").focus();
    btn(panel, "Set up").click();
    btn(panel, "Set up").click();
    await sleep(20);
    ok(setups.join() === "0" && btn(panel, "Set up").disabled && btn(panel, "Re-check").disabled && btn(panel, "Enable TPM access").disabled && window.__cusCalls.read === 0, "Set up calls main once, with no argument, and every action waits");
    window.__cusState = state(Object.assign({}, NONE, { cloud: "restart", vm: "restart", restart: { cloud: true, vm: true } }), {}, DONE);
    // The read after it is slow: the result is not said next to the old rows.
    const quick = window.cdbExtra.cuStatusRead;
    window.cdbExtra.cuStatusRead = function () { return sleep(80).then(quick); };
    let both = 0, waiting = 0;
    finish();
    for (let i = 0; i < 16; i++) {
      await sleep(10);
      const said = noticeText(panel, "setup"), old = pill(CLOUD) === "Needs setup" || pill(VM) === "Needs setup";
      if (old && /set\./.test(said)) both++;
      if (old && /^Checking this computer again/.test(said)) waiting++;
    }
    window.cdbExtra.cuStatusRead = quick;
    ok(both === 0 && waiting > 0, "a slow read: never \"permissions are set\" next to \"Needs setup\": " + both + "/" + waiting);
    ok(window.__cusCalls.read === 1 && !btn(panel, "Re-check").disabled, "then the status is read again");
    shows(CLOUD, "Restart needed", "The permission is set; it takes effect after a restart.", "after the run");
    shows(VM, "Restart needed", "The permission is set; it takes effect after a restart.", "after the run");
    ok(!hidden(headRestart()) && noticeText(panel, "restart").indexOf(CLOUD) > 0 && noticeText(panel, "restart").indexOf(VM) > 0 && !rowOf(panel, SETUP), "Restart now in the header, the Set up row is gone");
    ok(/^Both permissions are set\./.test(noticeText(panel, "setup")) && /cdb-tpm-access: enabled \(a -> b\)/.test(noticeText(panel, "setup")), "and what the helpers said: " + noticeText(panel, "setup"));
    ok(document.activeElement === btn(panel, "Re-check"), "the focus is not lost with the button that went away");
    textBudget(panel, "Cowork restart owed", 130);
    ok(!!btn(panel, "Disable TPM access") && !!btn(panel, "Disable KVM access") && !btn(panel, "Enable TPM access") && !btn(panel, "Enable KVM access"), "both enabled: the two undo buttons, no Enable");

    // --- after the restart, one step after the other
    await open(state(Object.assign({}, NONE, { cloud: "register", vm: "ok" }), {}, DONE));
    shows(CLOUD, "Needs one step", "Open the Cowork tab once so that Anthropic registers this computer.");
    shows(VM, "Ready", "The VM starts when you open Cowork or when a scheduled task runs.");
    ok(hidden(headRestart()) && !noticeText(panel, "restart"), "the restart is no longer owed");
    await open(state(Object.assign({}, NONE, { cloud: "ok", vm: "ok" }), {}, DONE));
    shows(CLOUD, "Ready", "Cloud tasks can use the screen, mouse and keyboard of this computer.");
    ok(!rowOf(panel, SETUP) && sect(panel, "setup").querySelectorAll(".cdbx-row").length === 2, "all set: two rows, nothing to do");
    textBudget(panel, "Cowork all OK", 100);

    // --- one permission left, or two prompts
    await open(state({ parts: ["kvm"], cloud: "ok", command: "/usr/bin/pkexec " + H + " enable kvm" }));
    ok(one(SETUP) === "Claude shows what it allows, then you enter your password once.", "one missing: " + one(SETUP));
    await open(state({ via: "single", command: PK_EN.command + "\n" + KPK_EN.command }));
    ok(one(SETUP) === "You choose what to allow, then enter your password twice, once per permission." && pres(rowOf(panel, SETUP)).join() === PK_EN.command + "\n" + KPK_EN.command, "two single actions: says so before the click");

    // --- no button possible: the command in the same place, with both risks in view
    const RT = "Everyone who logs in at this screen, and any program they run, can then use the TPM - and could clear it, which destroys disk-encryption keys stored in it.";
    const RK = "Everyone who logs in at this screen can then start virtual machines; it gives no administrator rights.";
    for (const c of [["appimage", "The AppImage cannot change system settings itself. Run this in a terminal, then restart Claude:"],
      ["container", "Run this on the host, not inside this container or sandbox, then restart Claude:"],
      ["nixos", "Add this to your NixOS configuration, then rebuild and restart Claude:"],
      ["terminal", "Claude cannot ask for your password here. Run this in a terminal, then restart Claude:"]]) {
      await open(state({ kind: c[0] === "nixos" ? "nixos" : "command", via: null, why: c[0], command: "the " + c[0] + " command" }, {}, { tpmEnable: { kind: "command", text: "t", where: "here" }, tpmDisable: null, kvmEnable: { kind: "command", text: "k", where: "here" }, kvmDisable: null }));
      const r = rowOf(panel, SETUP), box = r && r.querySelector(".cdbx-row-main > .cdbx-foldbody");
      ok(!btn(panel, "Set up") && one(SETUP) === c[1] && !!box && pres(box).join() === "the " + c[0] + " command" && !!btn(box, "Copy") && box.checkVisibility(), c[0] + ": no button, one command to copy: " + one(SETUP));
      ok(!!box && box.textContent.indexOf(RT) >= 0 && box.textContent.indexOf(RK) >= 0, c[0] + ": both risk sentences in view");
      ok(!btn(panel, "Enable TPM access") && !btn(panel, "Enable KVM access"), c[0] + ": no button in the manual part either");
      textBudget(panel, "Cowork " + c[0], null);
    }
    await open(state({ kind: "command", via: null, why: "terminal", parts: ["kvm"], cloud: "ok", command: "x" }));
    ok(rowOf(panel, SETUP).textContent.indexOf(RT) < 0 && rowOf(panel, SETUP).textContent.indexOf(RK) >= 0, "only KVM missing: only its risk");

    // --- VM packages
    const PKG = Object.assign({}, NONE, { cloud: "ok", vm: "packages", missing: ["QEMU", "OVMF firmware", "virtiofsd"] });
    await open(state(Object.assign({}, PKG, { packages: { kind: "command", text: "sudo apt install qemu-system-x86 ovmf virtiofsd" } })));
    shows(VM, "Packages missing", "Claude did not find QEMU, OVMF firmware and virtiofsd when it started.");
    ok(one("Install the VM packages") === "Run this in a terminal, then restart Claude:" && pres(rowOf(panel, "Install the VM packages")).join() === "sudo apt install qemu-system-x86 ovmf virtiofsd" &&
       !!btn(rowOf(panel, "Install the VM packages"), "Restart now"), "the distribution's command, and the restart it needs");
    await open(state(Object.assign({}, PKG, { missing: ["virtiofsd"], packages: { kind: "ostree", text: "rpm-ostree install qemu-system-x86 virtiofsd" } })));
    ok(one("Install the VM packages") === "Run this in a terminal, then restart the computer:" && !btn(rowOf(panel, "Install the VM packages"), "Restart now") && one(VM) === "Claude did not find virtiofsd when it started.", "an ostree image: restart the computer");
    await open(state(Object.assign({}, PKG, { packages: { kind: "nixos", text: "add qemu, OVMF to environment.systemPackages" } })));
    ok(one("Install the VM packages") === "In your NixOS configuration, add qemu, OVMF to environment.systemPackages, then rebuild and restart Claude.", "NixOS: " + one("Install the VM packages"));
    await open(state(PKG));
    ok(one("Install the VM packages") === "Install QEMU, OVMF firmware, virtiofsd with your package manager, then restart Claude." && !rowOf(panel, "Install the VM packages").querySelector("pre"), "an unknown distribution: no invented command");

    // --- the states nothing here can change, and the ones a user has to finish
    for (const c of [["notpm", CLOUD, "Not possible", "This computer has no TPM 2.0; cloud tasks still work with your files."],
      ["held", CLOUD, "Not possible", "Computer Use is switched off, by you, your organization or Anthropic."],
      ["nobridge", CLOUD, "Not possible", "Cloud tasks can work with your files, but Claude cannot control the screen on this Wayland desktop."],
      ["unreported", CLOUD, "Unknown", "Claude has not reported this yet; open Cowork once, then Re-check."],
      ["log-error", CLOUD, "Unknown", "Claude's log could not be read, so this is not known."],
      ["tpm-error", CLOUD, "Unknown", "Claude could not read the TPM device, so this is not known."],
      ["keyless", CLOUD, "Needs one step", "Claude can use the TPM but has no device key; run claude-desktop --diagnose in a terminal to see why."],
      ["novirt", VM, "Not possible", "Turn on virtualization (VT-x or AMD-V) in the firmware settings of this computer."],
      ["nokernel", VM, "Not possible", "The running Linux kernel has no vhost-vsock; if it was just updated, restart the computer."],
      ["debian12", VM, "Not possible", "Debian 12 has no usable virtiofsd, so the VM is not available here."],
      ["unreported", VM, "Unknown", "Claude has not reported this yet; open Cowork once, then Re-check."],
      ["noprobe", VM, "Unknown", "Claude's own check of the VM cannot be read in this build."],
      ["kvm-error", VM, "Unknown", "Claude could not read the KVM devices, so this is not known."]]) {
      await open(state(Object.assign({}, NONE, { cloud: "ok", vm: "ok" }, c[1] === CLOUD ? { cloud: c[0] } : { vm: c[0] })));
      shows(c[1], c[2], c[3], c[0]);
      ok(!rowOf(panel, SETUP), c[0] + ": no Set up that could not help");
      textBudget(panel, "Cowork " + c[0], 110);
    }
    for (const s of ["unreachable", "rotated"]) {
      await open(state(Object.assign({}, NONE, { cloud: s, vm: "ok" })));
      ok(/restart Claude/.test(one(CLOUD)) && !!btn(rowOf(panel, CLOUD), "Restart now"), s + ": says to restart, and has the button: " + one(CLOUD));
    }
    await open(state({ cloud: "session", parts: ["tpm"], vm: "ok" }));
    ok(pill(CLOUD) === "Needs setup" && /it can end when you log out/.test(one(CLOUD)) && !!btn(panel, "Set up"), "access without a rule: works now, Set up keeps it");
    await open(state(Object.assign({}, NONE, { cloud: "seat", vm: "foreign", group: "sudo usermod -aG tss \"$USER\"\nsudo usermod -aG kvm \"$USER\"" })));
    ok(pill(CLOUD) === "Needs one step" && pill(VM) === "Needs one step" && pres(rowOf(panel, "Join the device groups")).join() === "sudo usermod -aG tss \"$USER\"\nsudo usermod -aG kvm \"$USER\"" && /log out and back in/.test(one("Join the device groups")), "no access through the rule: the group commands");
    // The TPM opens, but the app cannot make its key.
    for (const k of [["owner", "The TPM has an owner password, so Claude cannot create its device key."], ["unusable", "Claude can open the TPM but could not use it; an owner password on the TPM is a known cause."]]) {
      await open(state(Object.assign({}, NONE, { cloud: "key-" + k[0], vm: "ok", key: k[0] }), { tpm: row("action", k[1]) }, DONE));
      shows(CLOUD, "Needs one step", k[1], "key " + k[0]);
      const kd2 = rowOf(panel, "Device key (TPM)");
      ok(pill("Device key (TPM)") === "Needs action" && rowState(kd2) === k[1] && pres(kd2).join() === "sudo tpm2_changeauth -c owner -p OLD_PASSWORD" && /restart Claude/.test(kd2.textContent) && /0x81000001/.test(kd2.textContent) &&
         pres(rowOf(panel, CLOUD)).join() === "sudo tpm2_changeauth -c owner -p OLD_PASSWORD" && !!btn(rowOf(panel, CLOUD), "Restart now"), k[0] + ": the command to remove it, the restart, and that it can stay");
      ok(/^Possible cause/.test(kd2.querySelector(".cdbx-foldbody").textContent) === (k[0] === "unusable"), k[0] + ": " + (k[0] === "unusable" ? "worded as a possible cause" : "worded as a fact"));
      textBudget(panel, "Cowork key " + k[0], 110);
    }
    await open(state(Object.assign({}, NONE, { cloud: "ok", vm: "ok" }), {}, DONE));
    ok(!rowOf(panel, "Device key (TPM)").querySelector("details") && !/tpm2_changeauth -c owner/.test(panel.textContent), "a key that works: no word of it");
    // Nobody at this screen: the group, and never a rule command.
    const NOSEAT = Object.assign({}, NONE, { cloud: "noseat", vm: "noseat" });
    const noseatActs = { tpmEnable: { kind: "noseat", text: "sudo usermod -aG tss \"$USER\"" }, tpmDisable: null, kvmEnable: { kind: "noseat", text: null }, kvmDisable: null };
    await open(state(Object.assign({}, NOSEAT, { group: "sudo usermod -aG tss \"$USER\"" }), {}, noseatActs));
    ok(/no login of yours at this computer's screen/.test(one(CLOUD)) && !btn(panel, "Set up") && !rowOf(panel, SETUP) && !!rowOf(panel, "Join the device groups") && !btn(panel, "Enable TPM access") && !btn(panel, "Enable KVM access"),
       "no seat: the group, no Set up and no Enable");
    ok(/helps only the person at this computer's screen/.test(rowOf(panel, "TPM access").textContent) && pres(rowOf(panel, "TPM access")).join() === "sudo usermod -aG tss \"$USER\"" && /no group you could join/.test(rowOf(panel, "VM access (KVM)").textContent),
       "  and the manual rows say why, with the group or that there is none");
    textBudget(panel, "Cowork no seat", 130);
    await open(state(Object.assign({}, NOSEAT, { nixos: true, group: "users.users.<your name>.extraGroups = [ \"tss\" ];" }), {}, noseatActs));
    ok(/Add this to your NixOS configuration, rebuild, then log in again:/.test(one("Join the device groups")), "NixOS: extraGroups");
    await open(state(Object.assign({}, NOSEAT, { nogroup: true, foreign: [] }), {}, noseatActs));
    ok(/no group you could join; log in at this computer's screen/.test(one("Log in at this computer's screen")) && !rowOf(panel, "Join the device groups"), "no seat and root:root: the one step there is");
    await open(state(Object.assign({}, NONE, { cloud: "foreign", vm: "ok", nogroup: true, foreign: ["/etc/udev/rules.d/x.rules"] })));
    ok(pres(rowOf(panel, "Check the other rule file")).join() === "/etc/udev/rules.d/x.rules" && /press Re-check/.test(one("Check the other rule file")), "another file and root:root: names the file");
    await open(state(Object.assign({}, NONE, { cloud: "nixos-on", vm: "nixos-on" })));
    ok(/option is on/.test(one(CLOUD)) && /option is on/.test(one(VM)) && /--diagnose/.test(rowOf(panel, VM).textContent) && !rowOf(panel, SETUP), "NixOS with the option on: not asked for again");
    await open(state(Object.assign({}, NONE, { cloud: "ok", vm: "modfail", modfail: "cdb-kvm-access: links done, but modprobe vhost_vsock failed" })));
    ok(/did not load/.test(one(VM)) && /links done, but modprobe vhost_vsock failed/.test(rowOf(panel, "Check the kernel module").textContent) && pres(rowOf(panel, "Check the kernel module")).join() === "modinfo vhost_vsock" && !rowOf(panel, "Load the kernel module"), "modprobe failed: the helper's line and the kernel hint");
    textBudget(panel, "Cowork module failed", 130);
    await open(state(Object.assign({}, NONE, { cloud: "ok", vm: "module", modprobe: "sudo modprobe vhost_vsock" })));
    ok(/vhost_vsock is not loaded/.test(one(VM)) && pres(rowOf(panel, "Load the kernel module")).join() === "sudo modprobe vhost_vsock" && /press Re-check/.test(one("Load the kernel module")), "the module missing: modprobe, then Re-check");
    await open(state(Object.assign({}, NONE, { cloud: "<img src=x>", vm: "future" })));
    ok(pill(CLOUD) === "Unknown" && pill(VM) === "Unknown", "a state this page does not know is Unknown, never Ready");

    // --- 3P
    await open(state({ cloud: "3p", parts: ["kvm"], command: "/usr/bin/pkexec " + H + " enable kvm" }, { tpm: row("na", "Not used in 3P mode"), cloud: row("na", "Not used in 3P mode") }, { tpmEnable: null, tpmDisable: null }, "3p"));
    shows(CLOUD, "Not used", "Cloud tasks are not available in 3P mode.", "3P");
    // Without the VM: 3P tasks run on without a shell, 1P has no local tasks. The row, its
    // Details, the check's line and "How Cowork chooses" have to say the same.
    const why = function () { return rowOf(panel, VM).querySelector(".cdbx-foldbody").textContent; };
    const choice = function () { return rowOf(panel, "How Cowork chooses where a task runs").textContent; };
    shows(VM, "Needs setup", "Claude has no permission yet to start a virtual machine. Tasks still run here, but without a shell.", "3P, VM denied");
    ok(/can still read and change files, but it cannot run commands/.test(why()) && /every task runs on this computer/.test(choice()) && /can still read and change files, but it cannot run commands/.test(choice()) && !/only option/.test(panel.textContent) &&
       /in 3P mode tasks still run here, without a shell/.test(sect(panel, "manual").textContent), "3P, VM denied: every place says the same: " + why());
    textBudget(panel, "Cowork 3P, VM denied", 130);
    for (const vm of ["needs", "restart", "seat", "foreign", "noseat", "nixos-on", "packages", "module", "modfail", "novirt", "nokernel", "debian12", "ok", "unreported", "noprobe", "kvm-error"]) {
      const none = !/^(ok|unreported|noprobe|kvm-error)$/.test(vm);
      for (const mode of ["3p", "1p"]) {
        await open(state(Object.assign({}, NONE, { cloud: mode === "3p" ? "3p" : "ok", vm: vm, missing: vm === "packages" ? ["QEMU", "OVMF firmware", "virtiofsd"] : [], restart: { cloud: false, vm: vm === "restart" } }), null, null, mode));
        const says = one(VM), all = rowOf(panel, VM).textContent;
        ok(/ Tasks still run here, but without a shell\.$/.test(says) === (none && mode === "3p") && says.split(/\s+/).length <= 25 && /only in Anthropic's cloud/.test(all) === (none && mode === "1p") && (mode === "3p" || !/still run|without a shell|still read/.test(all)),
           mode + ", VM " + vm + ": " + says + " (" + says.split(/\s+/).length + " words)");
      }
    }
    await open(state({ cloud: "3p", vm: "needs", restart: { cloud: false, vm: true } }, null, null, "3p"));
    ok(!/without a shell/.test(one(VM)), "3P: access that went away while Claude runs: the VM works until the restart: " + one(VM));
    await open(state());
    shows(VM, "Needs setup", "Claude has no permission yet to start a virtual machine.", "1P, VM denied");
    ok(!/still run|without a shell/.test(rowOf(panel, VM).textContent) && /without it, tasks can run only in the cloud/.test(choice()), "1P, VM denied: no promise of local tasks");
    await open(state({ cloud: "3p", parts: ["kvm"], command: "/usr/bin/pkexec " + H + " enable kvm" }, { tpm: row("na", "Not used in 3P mode"), cloud: row("na", "Not used in 3P mode") }, { tpmEnable: null, tpmDisable: null }, "3p"));
    ok(!!btn(panel, "Set up") && !rowOf(panel, "TPM access") && !!rowOf(panel, "VM access (KVM)"), "3P: Set up for the VM, nothing to set for the TPM");
    ok(Array.from(rowOf(panel, "How Cowork chooses where a task runs").querySelectorAll("a")).map(function (a) { return a.textContent; }).join() === "docs/cowork.md", "3P: no admin links");

    // --- what a run can end with
    window.cdbExtra.cuStatusSetup = function () { return Promise.resolve(answer); };
    const P = function (part, result, line) { return { part: part, result: result, exit: null, line: line || "", access: false }; };
    async function end(a) { answer = a; await open(state()); window.__cusCalls.read = 0; btn(panel, "Set up").click(); await sleep(60); return noticeText(panel, "setup"); }
    for (const c of [["cancelled", "The password window was cancelled."], ["declined", "The setup was not confirmed."], ["cooldown", "The virtual machine part is set and TPM access was left out. It can be set up in 28 s."], ["busy", "a TPM access change is already running - finish its prompt first"]]) {
      const n = await end({ ok: false, code: c[0], error: c[1], command: null, parts: [] });
      ok(!n && toastText() === "Nothing was changed. " + c[1].charAt(0).toUpperCase() + c[1].slice(1).replace(/([^.])$/, "$1.") && !!btn(panel, "Set up") && window.__cusCalls.read === 1, c[0] + ": one sentence, the button stays, read again: " + toastText());
    }
    let n = await end({ ok: false, code: "no-agent", error: "No polkit authentication agent answered, so no password window could open.", command: "sudo " + H + " enable tpm kvm", parts: [P("tpm", "notrun"), P("kvm", "notrun")] });
    ok(/^Nothing was changed\. No polkit/.test(n) && !btn(panel, "Set up") && pres(rowOf(panel, SETUP).querySelector(".cdbx-row-main > .cdbx-foldbody")).join() === "sudo " + H + " enable tpm kvm" && rowOf(panel, SETUP).textContent.indexOf(RT) >= 0,
       "no polkit agent: the command takes the button's place, with the risks: " + n);
    // Another page is opened while the status is read again: the result is a toast.
    const DONE_ONE = { ok: true, code: "done", error: null, command: null, parts: [P("tpm", "done", "cdb-tpm-access: enabled (a -> b)")] }, WARN = answer;
    const direct = window.cdbExtra.cuStatusRead;
    for (const [what, a, after, want] of [["a warning", WARN, direct, /^Nothing was changed\. No polkit .*Run this in a terminal instead: sudo .* enable tpm kvm/],
      ["a success", DONE_ONE, direct, /^The permission is set\./], ["a read that fails", WARN, function () { return Promise.reject(new Error("gone")); }, /^Nothing was changed\. No polkit /]]) {
      answer = a;
      await open(state());
      if (document.querySelector(".cdbx-toast")) document.querySelector(".cdbx-toast").textContent = "";
      window.cdbExtra.cuStatusRead = function () { return sleep(80).then(after); };
      btn(panel, "Set up").click();
      await sleep(30);
      document.getElementById("row-account").click();
      await sleep(150);
      window.cdbExtra.cuStatusRead = direct;
      ok(!panel.isConnected && want.test(toastText()), "another page while it reads, " + what + ": said in a toast: " + toastText());
    }
    answer = WARN;
    await open(state());
    btn(panel, "Set up").click();
    await sleep(60);
    btn(panel, "Re-check").click();
    await sleep(60);
    ok(!!btn(panel, "Set up") && !noticeText(panel, "setup"), "Re-check: the button is back (an agent may run now)");
    n = await end({ ok: false, code: "failed", error: "x", command: null, parts: [P("tpm", "done", "cdb-tpm-access: enabled (a -> b)"), P("kvm", "failed", "cdb-kvm-access: links done, but modprobe vhost_vsock failed")] });
    ok(/^Only one permission is set\./.test(n) && /cdb-kvm-access: links done, but modprobe vhost_vsock failed/.test(n) && n.indexOf("claude-desktop --diagnose") > 0 && !/sudo/.test(n), "one part failed: the helper's line and the report, not the same helper again: " + n);
    n = await end({ ok: false, code: "not-authorized", error: "The password window was cancelled, or the password was not accepted.", command: null, parts: [P("tpm", "notrun"), P("kvm", "notrun")] });
    ok(n === "Nothing was changed. The password window was cancelled, or the password was not accepted." && !!btn(panel, "Set up") && panel.querySelector('[data-cdbx-notice="setup"]').classList.contains("cdbx-info"),
       "not authorized (Plasma's Cancel, a wrong password): a neutral notice, the button stays, no command: " + n);
    n = await end({ ok: false, code: "failed", error: "x", command: "c", parts: [P("tpm", "failed", "cdb-tpm-access: left alone"), P("kvm", "failed", "cdb-kvm-access: left alone")] });
    ok(/^The setup is not complete\./.test(n), "both failed: " + n);
    n = await end({ ok: false, code: "cancelled", error: "the password window was cancelled", command: null, parts: [P("tpm", "done", "cdb-tpm-access: enabled"), P("kvm", "notrun")] });
    ok(/^Only one permission is set\. the password|^Only one permission is set\. The password|^Only one permission is set\./.test(n) && !/Nothing/.test(n), "the second password cancelled: not 'nothing was changed': " + n);
    n = await end({ ok: false, code: "unknown", error: "cdb-cowork-access ended in a way Claude does not know (exit code 77)", command: "c", parts: [P("tpm", "unknown"), P("kvm", "unknown")] });
    ok(/^Claude cannot tell whether the setup finished\./.test(n) && /exit code 77/.test(n) && /what this computer reports now/.test(n), "unknown: says so: " + n);
    n = await end({ ok: false, code: "refused", error: "cdb-cowork-access: <img src=x onerror=\"window.__xss=9\">", command: "c", parts: [P("tpm", "notrun"), P("kvm", "notrun")] });
    ok(/^Nothing was changed\./.test(n) && !panel.querySelector("img") && window.__xss !== 9, "a refusal: nothing changed, main's text stays text");
    n = await end({ ok: true, code: "done", parts: [P("tpm", "unchanged", "cdb-tpm-access: already enabled"), P("kvm", "unchanged", "cdb-kvm-access: already enabled")] });
    ok(/^This was already set\./.test(n), "nothing to change: " + n);
    window.cdbExtra.cuStatusSetup = function () { throw new Error("gone"); };
    await open(state());
    btn(panel, "Set up").click();
    await sleep(60);
    ok(/^Nothing was changed\. Gone\./.test(noticeText(panel, "setup")) && !btn(panel, "Set up").disabled, "a bridge that throws: said, and the page works on: " + noticeText(panel, "setup"));

    // --- the single Enable and Disable
    window.__cusCalls = { read: 0, enable: 0, disable: 0, reset: 0, kvmEnable: 0, kvmDisable: 0 };
    window.__cusEnable = { ok: false, code: "helper-4", error: "cdb-tpm-access: left alone: not our link", command: "sudo t enable" };
    await open(state());
    btn(panel, "Enable TPM access").click();
    await sleep(60);
    ok(window.__cusCalls.enable === 1 && /^Enable TPM access did not work\. cdb-tpm-access: left alone: not our link\./.test(noticeText(panel, "setup")) && noticeText(panel, "setup").indexOf("sudo t enable") > 0, "Enable TPM access: its channel once, the reason and the command: " + noticeText(panel, "setup"));
    window.__cusEnable = { ok: false, code: "declined", error: "Enable was not confirmed", command: null };
    btn(panel, "Enable TPM access").click();
    await sleep(60);
    ok(toastText() === "Nothing was changed. Enable was not confirmed." && !noticeText(panel, "setup"), "declined: " + toastText());
    await open(state(Object.assign({}, NONE, { cloud: "ok", vm: "ok" }), {}, DONE));
    window.__cusDisable = { ok: true, changed: true, message: "cdb-tpm-access: disabled", note: "Access stays on /dev/tpmrm0: another udev rule on this computer grants it." };
    btn(panel, "Disable TPM access").click();
    await sleep(60);
    ok(window.__cusCalls.disable === 1 && /^Done: cdb-tpm-access: disabled\. Access stays on \/dev\/tpmrm0: another udev rule on this computer grants it\.$/.test(noticeText(panel, "setup")), "Disable TPM access: its note stays on the page: " + noticeText(panel, "setup"));
    const FINAL = "Until the computer restarts, a device event can give the access back; restart the computer to make it final.";
    ok(["TPM access", "VM access (KVM)"].every(function (t) { return rowOf(panel, t).querySelector(".cdbx-foldbody").textContent.split(FINAL).length === 3; }), "Details: under Disable and next to the commands, until when the access can come back");
    btn(panel, "Disable KVM access").click();
    await sleep(60);
    ok(window.__cusCalls.kvmDisable === 1 && window.__cusCalls.kvmEnable === 0, "Disable KVM access uses its own channel");

    // --- folds survive a read; a failed read draws nothing
    rowOf(panel, "NixOS").querySelector("details").open = true;
    sect(panel, "manual").querySelector("summary").click();
    btn(panel, "Re-check").click();
    await sleep(60);
    ok(rowOf(panel, "NixOS").querySelector("details").open && sect(panel, "manual").open, "Re-check keeps what was folded open");
    sect(panel, "manual").querySelector("summary").click();
    await open({ ok: false, error: "main.log: EACCES" });
    ok(!panel.querySelector(".cdbx-row") && /The status is unavailable: main\.log: EACCES/.test(panel.querySelector(".cdbx-error").textContent) && !btn(panel, "Re-check").disabled, "a failed read: the error, no rows, Re-check works");
    window.__cusState = state();
    btn(panel, "Re-check").click();
    await sleep(60);
    ok(!panel.querySelector(".cdbx-error") && !!btn(panel, "Set up"), "and the next read draws the page");
    // Only the newest read draws.
    let late = null;
    window.cdbExtra.cuStatusRead = function () { return new Promise(function (res) { late = late || res; if (late !== res) res(state(Object.assign({}, NONE, { cloud: "ok", vm: "ok" }))); }); };
    document.getElementById("row-account").click();
    coworkItem.click();
    await sleep(20);
    ok(/Checking this computer/.test(document.querySelector(".cdbx-panel").textContent), "while it reads: one line");
    coworkItem.click();
    await sleep(40);
    late(state());
    await sleep(40);
    panel = document.querySelector(".cdbx-panel");
    ok(pill(CLOUD) === "Ready" && !btn(panel, "Set up"), "an older read that answers later changes nothing");
    // Re-check under way, then Set up: the late read must not draw live buttons over the run.
    window.cdbExtra.cuStatusRead = real.read;
    await open(state());
    late = null;
    window.cdbExtra.cuStatusRead = function () { return new Promise(function (res) { if (!late) late = res; else res(state()); }); };
    let end2 = null;
    window.cdbExtra.cuStatusSetup = function () { return new Promise(function (res) { end2 = res; }); };
    btn(panel, "Re-check").click();
    btn(panel, "Set up").click();
    await sleep(20);
    late(state());
    await sleep(40);
    ok(btn(panel, "Set up").disabled && btn(panel, "Re-check").disabled, "a read that answers while Set up runs draws nothing");
    end2({ ok: false, code: "declined", error: "the setup was not confirmed", command: null, parts: [] });
    await sleep(40);
    ok(!btn(panel, "Set up").disabled && !btn(panel, "Re-check").disabled, "and the run's own read draws the page again");
    // A main side or a preload older than this page.
    window.cdbExtra.cuStatusRead = real.read;
    const old = state();
    delete old.setup;
    await open(old);
    ok(pill(CLOUD) === "Unknown" && pill(VM) === "Unknown" && !btn(panel, "Set up") && !!btn(panel, "Enable TPM access"), "no setup facts from main: Unknown, the manual part still works");
    delete window.cdbExtra.cuStatusSetup;
    await open(state());
    ok(!btn(panel, "Set up") && pres(rowOf(panel, SETUP)).join() === "/usr/bin/pkexec " + H + " enable tpm kvm", "a preload without the call: the command instead of a dead button");
    delete window.cdbExtra.cuStatusRead;
    await open();
    ok(!btn(panel, "Re-check") && !panel.querySelector(".cdbx-row") && /does not expose the Cowork and Computer Use status bridge/.test(panel.querySelector(".cdbx-error").textContent), "a preload without the status calls: says why");
  } finally {
    window.cdbExtra.cuStatusRead = real.read;
    if (real.setup) window.cdbExtra.cuStatusSetup = real.setup; else delete window.cdbExtra.cuStatusSetup;
    window.__cusState = real.state;
    window.__cusEnable = { ok: true, changed: true, message: "cdb-tpm-access: enabled (a -> b)" };
    window.__cusDisable = { ok: true, changed: true, message: "cdb-tpm-access: disabled" };
  }
}

async function cusPanel(coworkItem, cuItem) {
  // The page the next remount() opens: remount(item) switches it.
  let at = cuItem;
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
  function btn2(root, text) { return Array.from(root.querySelectorAll("button")).find(function (b) { return b.textContent === text; }) || null; }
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
  const BG_SW = '.cdbx-switch[aria-label="let Computer Use work on a background display instead of your desktop"]';
  const AX_SW = '.cdbx-switch[aria-label="let Computer Use read app controls through the accessibility service"]';

  window.__cusCalls = { read: 0, enable: 0, disable: 0, reset: 0 };
  window.__cubgState = Object.assign({}, window.__cubgBase);
  setState(window.__cusRows(), { tpmEnable: PK_EN });
  let panel = await remount();
  ok(!!panel && !!panel.querySelector(".cdbx-cus"), "the Computer Use entry opens the status block directly");
  if (!panel || !panel.querySelector(".cdbx-cus")) return;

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
      ok(outcome === "resolve" ? !!row("desktop") : /The status is unavailable: boom/.test(document.querySelector(".cdbx-cus").textContent),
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

  // --- the links between the two pages, by click and landing section
  const cross = function (kind) { return document.querySelector('.cdbx-panel [data-cdbx-cross="' + kind + '"]'); };
  panel = await remount(coworkItem);
  const cuLink = btn2(panel, "Settings > Extra > Computer Use");
  ok(!!cuLink && !!cuLink.closest(".cdbx-fold"), "Cowork (Linux) links to Computer Use, in Details of the cloud row");
  cuLink.click();
  await sleep(60);
  ok(h1() === "Computer Use" && !!row("desktop") && !row("tpm"), "the link opens the Computer Use page: " + h1());
  ok(!!cross("cowork") && cross("cowork").textContent === "Open Cowork (Linux)" &&
     cross("cowork").querySelectorAll("button.cdbx-link").length === 1, "Computer Use links to Cowork (Linux): " + (cross("cowork") ? cross("cowork").textContent : "-"));
  cross("cowork").querySelector(".cdbx-link").click();
  await sleep(60);
  {
    const hit = document.querySelector(".cdbx-panel .cdbx-row.cdbx-flash .cdbx-title-t");
    ok(h1() === "Cowork (Linux)" && !!hit && hit.textContent === "Cloud tasks can use this computer", "the link opens Cowork (Linux) at the cloud row: " + h1());
  }

  // --- Computer Use: Status, then the one Options heading and the switches
  const readsBeforeCu = window.__cusCalls.read;
  panel = await remount(cuItem);
  ok(h1() === "Computer Use" && window.__cusCalls.read === readsBeforeCu + 1, "the Computer Use entry opens a page titled Computer Use, one status read");
  const sectionOf = function (n) { const w = n && n.closest("[data-cdbx-section]"); return w ? w.getAttribute("data-cdbx-section") : null; };
  ok(!!btn(panel, "Re-check") && !panel.querySelector(".cdbx-cubg-back") && !panel.querySelector(".cdbx-cus-help"),
     "it has Re-check, no Back and no Cowork help block");
  ok(headsOf() === "Status|Options", "two headings, Status then Options: " + headsOf());
  headlineContract(panel, "Computer Use page");
  ok(sectionOf(row("desktop")) === "status" && row("desktop").querySelector(".cdbx-title-t").textContent === "This desktop" && word("desktop") === "OK" &&
     !["tpm", "cloud", "kvm", "vsock", "vmTools", "vm"].some(function (k) { const r = row(k); return r && !r.hidden; }) && !panel.querySelector(".cdbx-cus-old"),
     "This desktop under Status, no Cowork row");
  {
    const titles = Array.prototype.map.call(panel.querySelectorAll('[data-cdbx-section="options"] .cdbx-row:not([hidden]) .cdbx-title-t'), function (n) { return n.textContent; });
    ok(titles.join("|") === ["Ask before Computer Use controls an app", "Escape stops Computer Use", "Computer Use on a background display",
      "Use wlroots-bridge on other Wayland compositors", "Computer Use: read app controls (accessibility)", "Show the glow while Claude uses the computer"].join("|"),
       "our six switches under Options (the two flag rows join them when the flag catalog has their flags, see codeSessionsRow and drawnCursorRow): " + titles.join("|"));
    ok(/claude-desktop --diagnose/.test(panel.querySelector(".cdbx-about").textContent), "About names claude-desktop --diagnose");
  }
  const optsHead = sect(panel, "options").querySelector(".cdbx-sec-h");
  const bg = panel.querySelector(BG_SW);
  const ax = panel.querySelector(AX_SW);
  const before = function (a, b) { return !!a && !!b && !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING); };
  ok(before(row("desktop"), optsHead) && before(optsHead, bg) && before(bg, ax),
     "status rows, then Options, then the background display switch, then the read app controls switch");
  ok(sectionOf(bg) === "options", "Options and the switches sit in one section");
  ok(!!ax && ax.closest(".cdbx-row").querySelector(".cdbx-title .cdbx-exp").textContent === "Experimental",
     "read app controls renders here with its Experimental badge");

  // --- "Ask before Computer Use controls an app": first under Options, on by
  // default, no badge; the switch writes a plain boolean. The remounts below
  // read the status again; the read count is restored after them.
  {
    const ASK_SW = '.cdbx-switch[aria-label="ask before Computer Use controls an app"]';
    let ask = panel.querySelector(ASK_SW);
    ok(!!ask && before(optsHead, ask) && before(ask, bg), "the ask switch is the first Options row, before the background display switch");
    const askRow = ask && ask.closest(".cdbx-row");
    ok(!!askRow && askRow.querySelector(".cdbx-title-t").textContent === "Ask before Computer Use controls an app" && !askRow.querySelector(".cdbx-exp"),
       "titled as decided, without an Experimental badge");
    ok(!!ask && ask.getAttribute("aria-checked") === "true" && rowState(askRow) === "On", "on by default: " + (askRow ? rowState(askRow) : "-"));
    ok(!!askRow && askRow.querySelector(".cdbx-caution").textContent.indexOf("Off: screenshots show the whole screen.") === 0 &&
       /in a card in the chat/.test(askRow.querySelector(".cdbx-foldbody").textContent) && /Off: every app can be controlled without asking, and screenshots show the whole screen/.test(askRow.querySelector(".cdbx-foldbody").textContent),
       "the caution and Details say what off does");
    window.__cuAskSets = [];
    if (ask) { ask.click(); await sleep(60); }
    ok(JSON.stringify(window.__cuAskSets) === "[false]" && ask.getAttribute("aria-checked") === "false",
       "clicking it writes false and turns the switch off: " + JSON.stringify(window.__cuAskSets));
    ok(/Computer Use controls apps without asking/.test(toastText()), "with its toast: " + toastText());
    window.__cuAskState = { ok: true, enabled: false, lockedByJsonc: true };
    panel = await remount();
    ask = panel.querySelector(ASK_SW);
    ok(!!ask && ask.getAttribute("aria-checked") === "false" && /Set in your overrides file/.test(ask.closest(".cdbx-row").textContent),
       "a .jsonc false locks it off and says where");
    window.__cuAskState = { ok: false, error: "Computer Use app approval is Linux only" };
    panel = await remount();
    ok(panel.querySelector(ASK_SW).closest(".cdbx-row").hidden && !panel.querySelector(BG_SW).closest(".cdbx-row").hidden, "a Linux-only refusal (win32 main side) hides only this row");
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
      const want = attr === "off" || attr === "whole" ? "Screenshots: whole screen" : attr === "unknown" ? "Screenshots: unknown"
        : /Not covered/.test(t) ? "Screenshots: some surfaces not covered" : "Screenshots: approved apps only";
      ok(rowState(row("desktop")) === want && row("desktop").querySelector(".cdbx-st").classList.contains("cdbx-owed") === /whole screen|some surfaces/.test(want),
         "  visible on the row: " + rowState(row("desktop")));
    }
    window.__cusState = { ok: true, rows: window.__cusRows(), actions: { tpmEnable: PK_EN }, screenshots: { ask: true, kwin: true, filtering: "filtered", session: "KDE Wayland" } };
    panel = await remount();
    ok(rowOf(panel, "Ask before Computer Use controls an app").querySelector(".cdbx-caution").textContent.indexOf("KDE Plasma (Wayland) always asks") === 0,
       "on KDE the ask row says it always asks");
    window.__cusState = { ok: true, rows: window.__cusRows(), actions: { tpmEnable: PK_EN } };
    panel = await remount();
    ok(shots() === null && rowState(row("desktop")) === "", "an older main side (no screenshots fact) draws no line and no state");
  }

  // --- policy restrictions at the top of the Status section (main's policy fact)
  {
    const note = function () { return document.querySelector('.cdbx-panel [data-cdbx-notice="policy"]'); };
    const items = function () { const n = note(); return n ? Array.prototype.map.call(n.querySelectorAll("li"), function (li) { return li.getAttribute("data-policy") + "=" + li.textContent; }) : []; };
    const rowNote = function () { return !!(row("desktop") && /Computer Use stays off while the restriction above applies/.test(row("desktop").querySelector(".cdbx-caution").textContent)); };
    const N = { state: "none" }, U = { state: "unknown" };
    const withPolicy = async function (policy) {
      window.__cusState = { ok: true, rows: window.__cusRows(), actions: { tpmEnable: PK_EN }, policy: policy };
      return remount();
    };
    const EVIL = "<img src=x onerror=window.__cdbPwned=1>";
    panel = await withPolicy({ allowedApps: { state: "list", count: 3, apps: ["org.gnome.Calculator", "firefox", EVIL] }, managed: N, compliance: N });
    let it = items();
    ok(!!note() && !note().classList.contains("cdbx-info") && !!(note().compareDocumentPosition(row("desktop")) & Node.DOCUMENT_POSITION_FOLLOWING) &&
       note().querySelector(".cdbx-notice-title").textContent === "Computer Use is off on this computer",
       "a list: one warning notice, above This desktop");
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
    keyboardContract(panel, "Computer Use, restricted");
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
      const fact = function (k) { const r = row(k); if (!r || r.hidden) return null; const one = r.querySelector(".cdbx-one").textContent.replace(/Details$/, "");
        const f = r.querySelector(".cdbx-foldbody"); return one + " | " + (f ? f.textContent : ""); };
      panel = await withFacts({ state: "held", kind: "code" }, { state: "off" });
      ok(/^A Code session is using Computer Use right now\. \| Only one session controls this computer at a time/.test(fact("lock") || "") && word("lock") === "Needs action" &&
         /restarting Claude clears it\.$/.test(fact("lock")) && (!row("ssh") || row("ssh").hidden), "lock held by a Code session: the row, how to free it: " + fact("lock"));
      ok(row("desktop").compareDocumentPosition(row("lock")) & Node.DOCUMENT_POSITION_FOLLOWING, "the lock row follows This desktop");
      panel = await withFacts({ state: "held", kind: "session" }, { state: "off" });
      ok(/^A Claude session is using/.test(fact("lock") || ""), "held by another kind of session: " + fact("lock"));
      panel = await withFacts({ state: "free" }, { state: "off" });
      ok((!row("lock") || row("lock").hidden) && (!row("ssh") || row("ssh").hidden), "free, SSH rule off: no rows");
      panel = await withFacts({ state: "unknown" }, { state: "unknown" });
      ok(word("lock") === "Unknown" && /^Could not read/.test(fact("lock") || "") && (!row("ssh") || row("ssh").hidden), "lock unknown: an Unknown row, never fine; SSH unknown: nothing claimed");
      panel = await withFacts(undefined, { state: "on" });
      ok((!row("lock") || row("lock").hidden) && /^Computer Use is not available to sessions whose Claude Code runs on another computer over SSH\. \| Anthropic's server has this rule on for your account\./.test(fact("ssh") || "") &&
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
  // --- Restart now and Reset screen sharing
  setState(window.__cusRows({ status: "action", fact: "accessible now - restart Claude to use it", note: "n" }), { restart: true });
  panel = await remount(cuItem);
  ok(!!row("desktop") && !btn(row("desktop"), "Restart now"), "a restart owed for Cowork: no Restart now on the Computer Use page's This desktop");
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
  ok(word("desktop") === "Unknown", "an unknown status renders Unknown: " + word("desktop"));
  window.__cusState = { ok: false, error: "main.log: EACCES" };
  panel = await remount(cuItem);
  ok(!Array.prototype.some.call(panel.querySelectorAll(".cdbx-cus-row"), function (n) { return !n.hidden; }) &&
     /unavailable: main\.log: EACCES/.test(panel.querySelector(".cdbx-cus .cdbx-error").textContent),
     "a failed read shows the error and no rows");
  ok(!!panel.querySelector(BG_SW), "and the switches are still there");
  window.__cusState = { ok: true, rows: window.__cusRows(), actions: { tpmEnable: PK_EN } };

  // --- an older preload: no status block, the switches keep their heading
  const savedRead = window.cdbExtra.cuStatusRead;
  delete window.cdbExtra.cuStatusRead;
  panel = await remount(cuItem);
  ok(!panel.querySelector(".cdbx-cus") && !btn(panel, "Re-check") &&
     /does not expose the Cowork and Computer Use status bridge .* reinstall/.test(noticeText(panel, "status")),
     "an older preload: no status block, no Re-check, and says why");
  ok(!!cross("cowork"), "an older preload keeps the link to Cowork (Linux)");
  ok(!!panel.querySelector(BG_SW) && Array.prototype.some.call(panel.querySelectorAll(".cdbx-sec-t"), function (n) { return n.textContent === "Options"; }),
     "and the switches still render under Options");
  window.cdbExtra.cuStatusRead = savedRead;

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

  // Press Enter -> opens Community, flashes Jira row, clears search input.
  sIn.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
  await sleep(60);
  ok(sIn.value === "", "search: activating an Extra result clears the search input");
  const pJira = document.querySelector(".cdbx-panel");
  ok(!!pJira && pJira.querySelector(".cdbx-h1").textContent === "Community",
     "search: Enter on Jira result opens Community");
  const jiraFlashed = pJira && Array.from(pJira.querySelectorAll(".cdbx-row.cdbx-flash .cdbx-title-t"))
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

  // Our own rows on a frame page: the section or the row, opened.
  for (const [q, title, check] of [
    ["original look", "Claude default", function (p) { return document.activeElement === sect(p, "stock").querySelector("summary"); }],
    ["animated backdrop", "Animated backdrop", function (p) { const r = rowOf(p, "Animated backdrop"); return r.classList.contains("cdbx-flash") && r.querySelector("details").open; }]
  ]) {
    setUpstreamEmpty();
    await typeQuery(q);
    const o = Array.from(lb.querySelectorAll('.cdbx-sr-opt[data-cdbx-sr-kind="themes"]')).find(function (b) { return b.textContent.indexOf(title) >= 0; });
    ok(!!o, "search: '" + q + "' finds " + title);
    if (!o) continue;
    o.click();
    await sleep(80);
    const p = document.querySelector(".cdbx-panel");
    ok(p.classList.contains("cdbx-frame") && check(p), "search: and opens Themes there");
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
      ok(!!pFlags && pFlags.querySelector(".cdbx-h1").textContent === "Anthropic",
         "search: clicking flag result opens Anthropic");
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
  for (const [q, kind, title, want] of [["vhost-vsock", "cowork", "Tasks can run in a VM on this computer", "Cowork (Linux)"],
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
    {
      ok(!!pg && Array.from(pg.querySelectorAll(".cdbx-row.cdbx-flash .cdbx-title-t")).some(function (n) { return n.textContent.indexOf(title) === 0; }),
         "search: and flashes the " + title + " row");
    }
  }

  // 6. No-match query restores upstream empty state cleanly.
  const emNone = setUpstreamEmpty();
  await typeQuery("zzzz_no_such_setting_xyz");
  ok(!lb.querySelector(".cdbx-sr-wrap"), "search: non-matching query injects no Extra wrapper");
  ok(emNone.style.display !== "none", "search: upstream empty state stays visible when Extra also has 0 matches");

  // 7. Drift guard: every row title rendered on Community is searchable.
  items[1].click();
  await sleep(60);
  const featIds = Array.from(document.querySelectorAll(".cdbx-panel .cdbx-title-t"))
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
  ok(featIds.length > 20 && missingFeat.length === 0,
     "search: every Community row is searchable (missing: " + missingFeat.join(", ") + ")");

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
  // On Cowork (Linux) "cloud" and "local" are the two outcome rows: the row flashes.
  function landedRow() { const n = document.querySelector(".cdbx-panel .cdbx-row.cdbx-flash .cdbx-title-t"); return n ? n.textContent : null; }
  const CLOUD_ROW = "Cloud tasks can use this computer", VM_ROW = "Tasks can run in a VM on this computer";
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
  ok(r === true && h1() === "Cowork (Linux)" && landedRow() === VM_ROW && window.__openCalls === 0,
     "mounted: opens Cowork (Linux) at the VM row without asking main: " + [r, h1(), landedRow(), window.__openCalls].join("|"));
  r = window.__cdbExtraOpen("cowork", "cloud");
  await sleep(60);
  ok(r === true && landedRow() === CLOUD_ROW, "and at the cloud row: " + landedRow());
  r = window.__cdbExtraOpen("cowork", "manual");
  await sleep(60);
  ok(r === true && focusedSection() === "manual" && document.querySelector('.cdbx-panel [data-cdbx-section="manual"]').open, "and at Manual setup and details, unfolded: " + focusedSection());
  document.querySelector('.cdbx-panel [data-cdbx-section="manual"] > summary').click();
  r = window.__cdbExtraOpen("cowork", "<img src=x>");
  await sleep(60);
  ok(r === true && h1() === "Cowork (Linux)" && focusedSection() === null && landedRow() === null, "an unknown section opens the page at the top");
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

  // Settings opens with the caret in the dialog's own Search field.
  document.getElementById("row-account").click();
  document.querySelector("input[data-settings-search]").focus();
  window.__cdbExtraOpen("features");
  await sleep(60);
  ok(document.activeElement === document.querySelector(".cdbx-panel .cdbx-search"), "the page's search box takes the caret from the dialog's Search");
  // A dialog takes the focus for itself when the element that has it goes away.
  {
    const d = document.querySelector('[role="dialog"]');
    const grab = function (ev) { if (!ev.relatedTarget) setTimeout(function () { d.focus(); }, 5); };
    d.addEventListener("focusout", grab);
    for (const kind of ["cu", "themes", "shortcuts", "models"]) {
      window.__cdbExtraOpen(kind);
      await sleep(100);
      ok(document.activeElement === document.querySelector(".cdbx-panel .cdbx-search"), "from page to page: " + kind + " keeps the caret in its search box: " + (document.activeElement && document.activeElement.className));
    }
    d.removeEventListener("focusout", grab);
  }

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
  ok(r === true && window.__openCalls === 1 && h1() === "Cowork (Linux)" && landedRow() === CLOUD_ROW && window.__cdbExtraPending === null,
     "not mounted, cowork: the mount opens Cowork (Linux) at the cloud row: " + [window.__openCalls, h1(), landedRow()].join("|"));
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
  let panel = document.querySelector(".cdbx-panel");
  ok(!!panel, "the Models panel is mounted");
  if (!panel) return;
  await frameContract("Models", ["Saved by this page=claude-desktop-extra.json", "Your own overrides=claude-desktop-extra.jsonc", "Stored API keys=custom-models"]);
  if (!panel.classList.contains("cdbx-frame")) return;
  const status = () => document.querySelector(".cdbx-panel .cdbx-models-status");
  const titleOf = (n) => n.querySelector(".cdbx-title-t").textContent;
  const state = status() && status().querySelector(".cdbx-st");
  ok(!!state && state.textContent === "On - 2 models, 2 providers", "the state counts models and providers: " + (state && state.textContent));
  {
    const sw = status().querySelector(".cdbx-switch[role=switch]");
    ok(!!sw && sw.getAttribute("aria-checked") === "true" && !sw.disabled && titleOf(status()) === "Custom models" &&
       status().querySelector(".cdbx-one").textContent.indexOf("Lists the models below in the Code tab's model picker.") === 0,
       "the page opens on the Custom models row with its switch, on");
    const order = Array.from(panel.querySelectorAll(".cdbx-sec-t")).map((t) => t.textContent);
    ok(order.join(",") === "Custom models,Providers,Background work", "the sections, providers before the app-wide choices: " + order.join(","));
    ok(panel.querySelector(".cdbx-lead").textContent === "Use models from other providers in Code sessions, next to Anthropic's and with your own key.",
       "the lead sentence");
  }
  const reloadBtn = panel.querySelector(".cdbx-models-reload");
  ok(!!reloadBtn && reloadBtn.textContent === "Reload the Code tab" && /picker/.test(reloadBtn.title),
     "a Reload the Code tab button sits next to the switch (the picker is drawn from the page's bootstrap)");
  ok(!!reloadBtn && reloadBtn.nextElementSibling === status().querySelector(".cdbx-switch"), "in the status row, before its switch");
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
  const about = panel.querySelector(".cdbx-about .cdbx-foldbody");
  ok(!!about && /in open sessions too/.test(about.textContent) && /when a session opens/.test(about.textContent) &&
     /opened while custom models were off needs reopening/.test(about.textContent) && /secrets\.json.*only you can read/.test(about.textContent) &&
     !/routes\.json/.test(panel.textContent),
     "About this page says when a change takes effect and where keys are kept: " + (about && about.textContent));
  ok(panel.querySelector(".cdbx-foot p").textContent === "This page never writes API keys into the two config files. A value in your own overrides wins and locks the control.",
     "the footer says it in one line: " + panel.querySelector(".cdbx-foot p").textContent);
  {
    const d = status().querySelector(".cdbx-foldbody").textContent;
    ok(/pass through a small forwarder inside the app/.test(d) && /all others go on to Anthropic unchanged/.test(d) &&
       /Off: nothing on this page is used, and your providers are kept\./.test(d) && !noticeText(panel, "routing"),
       "routing on: the forwarder is explained in Details, and there is no routing notice: " + d);
    const LIMITS = [
      "Custom models run only in Code sessions on this computer - not in Chat, SSH, WSL or Cowork sessions. To run Chat and Cowork on your own models, use third-party inference (Deployment); it replaces the claude.ai login for this profile.",
      "A Code session has either custom models or Remote Control. Turning Remote Control on in a session on a Claude model restarts it without custom models; its background shell commands stop. A session on a custom model cannot turn it on.",
      "Programs started inside a Code session (shell commands, hooks, MCP servers) can reach the local forwarder and use these providers.",
      "Custom models that are not listed as 1M share one context size per session: the smallest one declared."];
    window.__cmLimits = LIMITS;
    const lim = panel.querySelectorAll(".cdbx-about li");
    ok(lim.length === 4 && Array.from(lim).every((li, i) => li.textContent === LIMITS[i]) &&
       (panel.textContent.match(/restarts it without custom models/g) || []).length === 1,
       "switch on: About this page lists the four limits, the either-or said once: " + Array.from(lim).map((x) => x.textContent).join(" | "));
    const depLink = panel.querySelector(".cdbx-about li .cdbx-link");
    ok(!!depLink && depLink.textContent === "Deployment" && panel.querySelectorAll(".cdbx-about li .cdbx-link").length === 1,
       "the limits link the word Deployment (and only that) to the Deployment panel");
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
    Array.from(uf.querySelectorAll("button")).find((b) => b.textContent === "Cancel").click();
  }
  {
    // The web-search warning sits in the web-search row.
    const wsRowEl = panel.querySelector("select.cdbx-models-websearch").closest(".cdbx-row");
    const warn = wsRowEl.querySelector(".cdbx-models-warn");
    ok(!!warn && /marked without the web search tool/.test(warn.textContent) &&
       !wsRowEl.querySelector("select.cdbx-models-smallfast"),
       "a searchConflict from the main side shows as a warning in the web-search row");
  }
  let cards = panel.querySelectorAll(".cdbx-models-card");
  ok(cards.length === 2, "one card per provider (" + cards.length + ")");
  if (cards.length !== 2) return;
  ok(cards[0].querySelector(".cdbx-title-t").textContent === "deepseek", "the editable provider is titled by its id");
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
  ok(!!sa && /general-purpose and Plan/.test(sa.closest(".cdbx-row").querySelector(".cdbx-foldbody").textContent) &&
     /Explore always uses/.test(sa.closest(".cdbx-row").querySelector(".cdbx-foldbody").textContent),
     "its Details name the built-in types it affects, and the one it does not");
  sa.value = "claude-deepseek-flash";
  sa.dispatchEvent(new Event("change", { bubbles: true }));
  await sleep(40);
  ok(window.__cmWrites.indexOf("subagent-set:claude-deepseek-flash") >= 0, "picking a model writes its alias: " + JSON.stringify(window.__cmWrites));
  window.__cmWrites = [];
  const an = panel.querySelector("button.cdbx-models-announce-box.cdbx-switch[role=switch]");
  ok(!!an && an.getAttribute("aria-checked") === "true" && !an.disabled, "Tell Claude about custom models is a switch, on");
  const anText = document.querySelector(".cdbx-panel .cdbx-models-announce");
  ok(!!anText && /^Custom models available in this app/.test(anText.textContent) && /sub-agent type deepseek-flash/.test(anText.textContent),
     "and the line new sessions get is in its Details");
  document.querySelector(".cdbx-panel button.cdbx-models-announce-box").click();
  await sleep(40);
  ok(window.__cmWrites.indexOf("announce-set:false") >= 0, "switching it off writes false: " + JSON.stringify(window.__cmWrites));
  window.__cmWrites = [];
  {
    const rc = document.querySelector("button.cdbx-models-prefer-rc-box.cdbx-switch[role=switch]");
    ok(!!rc && rc.getAttribute("aria-checked") === "false" && !rc.disabled && !rc.title &&
       rc.getAttribute("aria-label") === "prefer Remote Control in new sessions", "Prefer Remote Control is a switch, off by default");
    ok(document.querySelector("button.cdbx-models-announce-box").closest(".cdbx-row").nextElementSibling === rc.closest(".cdbx-row"), "it sits right after the announce row");
    ok(/Prefer Remote Control in new sessions/.test(rc.closest(".cdbx-row").textContent) &&
       rc.closest(".cdbx-row").querySelector(".cdbx-foldbody").textContent === "A Code session has either custom models or Remote Control. It works together with the app's own setting \"Remote Control on by default\". Sessions you start on a custom model keep custom models." &&
       rowState(rc.closest(".cdbx-row")) === "Off" &&
       /Sessions you start on a custom model keep custom models\./.test(rc.closest(".cdbx-row").textContent), "its title and note are shown");
    rc.focus();
    rc.click();
    rc.click();
    ok(rc.getAttribute("aria-busy") === "true" && !rc.disabled, "the switch is busy while the call runs, not disabled");
    await sleep(40);
    ok(window.__cmWrites.join() === "prefer-rc-set:true", "a second press while it saves writes nothing; switching it on writes true: " + JSON.stringify(window.__cmWrites));
    ok(!rc.isConnected && document.activeElement === document.querySelector("button.cdbx-models-prefer-rc-box"), "Models is drawn again after a write: the focus is on the same switch");
    ok(((document.querySelector(".cdbx-toast") || {}).textContent || "") === "New sessions on a Claude model start without custom models, for Remote Control",
       "the toast says what the switch guarantees: " + ((document.querySelector(".cdbx-toast") || {}).textContent || ""));
    window.__cmWrites = [];
  }
  cards = document.querySelectorAll(".cdbx-panel .cdbx-models-card");
  panel = document.querySelector(".cdbx-panel");
  ok(cards[1].classList.contains("cdbx-models-locked") && !!cards[1].querySelector(".cdbx-lock") &&
     /^Set in your overrides file\. Open the file$/.test(cards[1].querySelector(".cdbx-lock").textContent) &&
     /edited in claude-desktop-extra\.jsonc, not here/.test(cards[1].querySelector(".cdbx-foldbody").textContent),
     "the .jsonc provider is drawn locked and says so");
  ok(rowState(cards[1].querySelector(".cdbx-row")) === "Key missing" && /MISSING/.test(cards[1].querySelector(".cdbx-foldbody").textContent) &&
     /^Sessions on these models fail until a key is set\./.test(cards[1].querySelector(".cdbx-caution").textContent), "a provider without a key says so, without opening anything");
  ok(!cards[1].querySelector(".cdbx-models-add") && !Array.from(cards[1].querySelectorAll("button")).some((b) => /^(Edit|Remove)$/.test(b.textContent)),
     "a locked provider offers neither Add a model nor Edit nor Remove");
  const storedText = cards[0].querySelector(".cdbx-foldbody").textContent;
  ok(rowState(cards[0].querySelector(".cdbx-row")) === "Key stored" && storedText.indexOf("The key is stored in /home/u/.config/Claude/custom-models/secrets.json, which only you can read") === 0 &&
     /Remove also deletes the stored key\./.test(storedText), "its key is stored, and Details say where: " + storedText);
  const row = cards[0].querySelector(".cdbx-models-list .cdbx-row");
  const oneOf = (r) => r.querySelector(".cdbx-one").textContent.replace(/Details$/, "");
  const foldOf = (r) => r.querySelector(".cdbx-foldbody").textContent;
  ok(!!row && titleOf(row) === "DeepSeek Flash" && oneOf(row) === "In the picker as claude-deepseek-flash[1m]." && rowState(row) === "1M context" &&
     /Default effort max/.test(foldOf(row)), "the model row states the id it is listed under, its context and default effort: " + (row && row.textContent));
  ok(/sub-agent type deepseek-flash/.test(foldOf(row)), "and its sub-agent type");
  const gwRow = cards[1].querySelector(".cdbx-models-list .cdbx-row");
  ok(/No sub-agent type\./.test(foldOf(gwRow)), "a model without one says so");
  ok(oneOf(gwRow) === "In the picker as claude-gw-model." && rowState(gwRow) === "200k context", "a 200k model says so");
  ok(/Effort levels: low, high, max\./.test(cards[0].querySelector(".cdbx-foldbody").textContent), "the provider card states its effort levels");

  // The search finds a provider and a model by name, and leaves no empty card.
  {
    await type("gw-model");
    ok(shownRows(panel).join() === "gw,gw-model" || shownRows(panel).join() === "gw-model", "search finds a model by name: " + shownRows(panel));
    ok(cards[0].hidden && !cards[1].hidden, "the card without a hit is gone");
    await type("deepseek flash");
    ok(shownRows(panel).indexOf("DeepSeek Flash") >= 0 && cards[1].hidden, "search finds a model by its display name: " + shownRows(panel));
    await type("api.deepseek.com");
    ok(shownRows(panel).join() === "deepseek", "search finds a provider by its address: " + shownRows(panel));
    await type("restarts it without");
    await type("");
    ok(!cards[0].hidden && !cards[1].hidden, "and the empty box brings the cards back");
  }
  keyboardContract(panel, "Models");
  textBudget(panel, "Models with two providers", null);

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
  ok(!!addForm && addForm.previousElementSibling === rowOf(panel, "Add more"), "Add a provider opens the form under its row");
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
    const pdetect = Array.from(addForm.querySelectorAll("button")).find((b) => b.textContent === "Detect");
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
  Array.from(card0.querySelectorAll(".cdbx-row-aside button")).find((b) => b.textContent === "Edit").click();
  await sleep(30);
  const editForm = card0.querySelector(".cdbx-models-form");
  ok(!!editForm, "edit opens the provider form in the card");
  if (editForm) {
    const edetect = Array.from(editForm.querySelectorAll("button")).find((b) => b.textContent === "Detect");
    ok(!!edetect && !edetect.disabled, "detect is live on a saved provider with a key and a model");
    edetect.click();
    await sleep(60);
    ok(window.__cmWrites.indexOf("probe:deepseek:") >= 0, "detect probes the provider (its first model)");
    const elv = editForm.querySelectorAll(".cdbx-models-level input[type=checkbox]");
    ok(Array.from(elv).map((c) => c.checked).join(",") === "true,false,false,false,true", "the boxes follow the provider's answer");
    Array.from(editForm.querySelectorAll("button")).find((b) => b.textContent === "Cancel").click();
  }
  {
    // A save that moved the base URL to another host: the main side cleared
    // the key, and the toast asks for it again.
    const cfg = window.__cmConfig;
    window.__cmConfig = Object.assign({}, cfg, { keyCleared: true });
    const cardE = panel.querySelectorAll(".cdbx-models-card")[0];
    Array.from(cardE.querySelectorAll(".cdbx-row-aside button")).find((b) => b.textContent === "Edit").click();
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
      Array.from(c.querySelectorAll(".cdbx-row-aside button")).find((b) => b.textContent === "Edit").click();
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
      Array.from(card.querySelectorAll(".cdbx-row-aside button")).find((b) => b.textContent === "Edit").click();
      await sleep(30);
      const f = card.querySelector(".cdbx-models-form");
      const s = f && Array.from(f.querySelectorAll("button")).find((b) => b.textContent === "Save");
      if (s) { s.click(); await sleep(60); }
    };
    window.__cmConfig = JSON.parse(JSON.stringify(cfg));
    // The stored User-Agent and switch fill the edit form; a native provider has no switch.
    const editedForm = async () => {
      const card = panel.querySelectorAll(".cdbx-models-card")[0];
      Array.from(card.querySelectorAll(".cdbx-row-aside button")).find((b) => b.textContent === "Edit").click();
      await sleep(30);
      return card.querySelector(".cdbx-models-form");
    };
    window.__cmConfig.providers[0].userAgent = "Other/2.0";
    window.__cmConfig.providers[0].sessionHeader = "x-opencode-session";
    window.__cmConfig.providers[0].stripBillingHeader = true;
    await saveVia(panel.querySelectorAll(".cdbx-models-card")[0]);
    const cardState0 = panel.querySelectorAll(".cdbx-models-card")[0].querySelector(".cdbx-foldbody").textContent;
    const cardState1 = panel.querySelectorAll(".cdbx-models-card")[1].querySelector(".cdbx-foldbody").textContent;
    ok(cardState0.indexOf("Session header: x-opencode-session.") !== -1 && cardState1.indexOf("Session header") === -1,
       "provider card shows session header when set and omits it when empty: " + cardState0);
    let ef = await editedForm();
    ok(fieldControl(ef, "User-Agent").value === "Other/2.0" &&
       fieldControl(ef, "Session header").value === "x-opencode-session" &&
       fieldControl(ef, "Drop the billing line").checked === true,
       "a compatible provider's form shows its User-Agent, Session header and its billing-line switch");
    Array.from(ef.querySelectorAll("button")).find((b) => b.textContent === "Cancel").click();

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
    ok(xssCard.querySelector(".cdbx-foldbody").textContent.indexOf('<img src=x onerror="window.__xss=5">') !== -1 &&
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
    Array.from(ef.querySelectorAll("button")).find((b) => b.textContent === "Cancel").click();
    const cardS = panel.querySelectorAll(".cdbx-models-card");
    const line = cardS[0].querySelector(".cdbx-models-shadowed");
    ok(!!line && /^Skipped: claude-opus-5-5, claude-sonnet-5-5 - listed under this provider's id, they would still carry one of Anthropic's own model ids/.test(line.textContent) &&
       /Give the provider another id, or remove them\./.test(line.textContent) && /cdbx-models-warn/.test(line.className),
       "models that would still carry an Anthropic id are named as skipped, as a warning: " + (line && line.textContent));
    ok(!cardS[1].querySelector(".cdbx-models-shadowed"), "no such line on a provider without any");
    ok(/Anthropic's API on your API credit: the CLI's requests go as they are \(prompt caching kept\), Claude models listed as claude-deepseek-<model>/.test(cardS[0].textContent) &&
       !/Anthropic's API on your API credit/.test(cardS[1].textContent), "a native provider's card says how it is used");
    const rm = line && line.querySelector("button");
    ok(!!rm && rm.textContent === "Remove them", "with a button to remove them");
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

  {
    const fold = () => rowOf(document.querySelector(".cdbx-panel"), "Web search model").querySelector("details");
    fold().open = true;
    const s = document.querySelector(".cdbx-panel select.cdbx-models-websearch");
    s.value = ""; s.dispatchEvent(new Event("change", { bubbles: true }));
    await sleep(40);
    ok(fold().open === true && !s.isConnected, "a write redraws the page and keeps open Details open");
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
  const test = btns.find((b) => b.textContent === "Test");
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
  {
    // While it runs, and when the provider refuses.
    const real = window.cdbExtra.customModelsTest;
    let done;
    window.cdbExtra.customModelsTest = function () { return new Promise((r) => { done = r; }); };
    const card = panel.querySelectorAll(".cdbx-models-card")[0];
    const t = Array.from(card.querySelectorAll(".cdbx-row-aside button")).find((b) => b.textContent === "Test");
    t.click(); await sleep(20);
    ok(t.disabled && t.textContent === "Testing...", "a running test says so: " + t.textContent);
    done({ ok: false, error: "HTTP 401" }); await sleep(30);
    const l = card.querySelector(".cdbx-models-testline");
    ok(!t.disabled && t.textContent === "Test" && l.textContent === "Provider deepseek: HTTP 401" && l.classList.contains("cdbx-models-warn"),
       "a failed test stays on the card as a warning: " + l.textContent);
    window.cdbExtra.customModelsTest = real;
  }
  // The locked card has no key: test says so on the card instead of staying mute.
  const lockedTest = Array.from(panel.querySelectorAll(".cdbx-models-card")[1].querySelectorAll(".cdbx-row-aside button")).find((b) => b.textContent === "Test");
  if (lockedTest) {
    window.__cmWrites = [];
    lockedTest.click(); await sleep(20);
    const line2 = panel.querySelectorAll(".cdbx-models-card")[1].querySelector(".cdbx-models-testline");
    ok(!!line2 && !line2.hidden && /no API key/.test(line2.textContent) && window.__cmWrites.indexOf("test:gw") < 0,
       "test without a key explains instead of calling the bridge: " + (line2 && line2.textContent));
  }
  const rm = btns.find((b) => b.textContent === "Remove");
  if (rm) {
    rm.click();
    await sleep(20);
    ok(rm.textContent === "Click again to remove" && window.__cmWrites.indexOf("provider-delete:deepseek") < 0, "remove asks for a second click");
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
      notes[c.querySelector(".cdbx-title-t").textContent] = Array.from(c.querySelectorAll(".cdbx-models-sent"));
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
    const kc = Array.from(pk.querySelectorAll(".cdbx-models-card")).find((c) => titleOf(c) === "ollama");
    const ks = kc && kc.querySelector(".cdbx-st");
    ok(!!ks && ks.textContent === "No key needed" && !ks.classList.contains("cdbx-owed") && !/MISSING/.test(kc.textContent),
       "a keyless provider's card says the key is not needed, not MISSING: " + (ks && ks.textContent));
    const kw = kc && kc.querySelector(".cdbx-caution");
    ok(!!kw && kw.textContent === "This endpoint is not on this computer: requests to it go out without a key.Details", "and warns that requests go out without a key");
    ok(/128k context/.test(kc.textContent), "the model row names its 128k context");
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
    const kc2 = Array.from(document.querySelectorAll(".cdbx-panel .cdbx-models-card")).find((c) => titleOf(c) === "ollama");
    const kt = Array.from(kc2.querySelectorAll("button")).find((b) => b.textContent === "Test");
    ok(!!kt && !kt.disabled && /no key needed/.test(kt.title), "test is usable, its title says no key is needed: " + (kt && kt.title));
    window.__cmWrites = [];
    kt.click();
    await sleep(40);
    ok(window.__cmWrites.indexOf("test:ollama") >= 0, "and calls the bridge (no key required)");
    window.__cmConfig = Object.assign({}, window.__cmConfig, { providers: saved });
  }
  // On, the forwarder still starting: said in the state, no warning.
  window.__cmConfig = Object.assign({}, window.__cmConfig, { routing: { ok: false, starting: true, reason: "the local forwarder is starting" } });
  modelsItem.click();
  await sleep(120);
  {
    const ps = document.querySelector(".cdbx-panel");
    ok(rowState(status()) === "On - 2 models, 2 providers, listed once the local forwarder has started", "routing starting: the state says so: " + rowState(status()));
    ok(!noticeText(ps, "routing"), "routing starting: no warning");
  }
  // On, but routing unavailable (another gateway in the session env): the
  // reason in plain words, as a warning notice.
  window.__cmConfig = Object.assign({}, window.__cmConfig, { routing: { ok: false,
    reason: "another gateway is configured: ANTHROPIC_BASE_URL points to https://llm.corp.example" } });
  modelsItem.click();
  await sleep(120);
  {
    const pr = document.querySelector(".cdbx-panel");
    const note = pr.querySelector('[data-cdbx-notice="routing"]');
    ok(!!note && !note.classList.contains("cdbx-info") && /These models are not listed right now/.test(note.textContent) &&
       note.textContent.indexOf("another gateway is configured: ANTHROPIC_BASE_URL points to https://llm.corp.example.") !== -1,
       "routing unavailable: the page says why, as a warning: " + (note && note.textContent));
    ok(rowState(status()) === "On - 2 models, 2 providers, not listed right now",
       "routing unavailable: the state no longer says the models are in the picker: " + rowState(status()));
    const limU = pr.querySelectorAll(".cdbx-about li");
    ok(limU.length === 4 && limU[1].textContent === window.__cmLimits[1], "routing unavailable: the limits are still there");
  }
  // Off but configured: the state says nothing is in use, and the switch turns it on.
  window.__cmConfig = Object.assign({}, window.__cmConfig, { enabled: false, routing: { ok: false, reason: "" } });
  window.__customModelsCalls = [];
  modelsItem.click();
  await sleep(120);
  {
    const p2 = document.querySelector(".cdbx-panel");
    const sw = status().querySelector(".cdbx-switch");
    ok(!!sw && sw.getAttribute("aria-checked") === "false" && !sw.disabled, "off: the switch is off and usable");
    ok(rowState(status()) === "Off - 2 models, 2 providers configured, not in use", "off: the state says nothing is in use: " + rowState(status()));
    ok(!noticeText(p2, "routing"), "off: no routing notice");
    if (sw) { sw.click(); await sleep(60); }
    ok(window.__customModelsCalls.length === 1 && window.__customModelsCalls[0] === true, "off: the switch calls customModelsSet(true) once: " + JSON.stringify(window.__customModelsCalls));
  }
  // Everything set in the .jsonc: lock lines, controls disabled, no reload button.
  {
    const saved = window.__cmConfig;
    window.__cmConfig = Object.assign({}, saved, { enabled: true, lockedByJsonc: true, webSearchLocked: true, smallFastModelLocked: true,
      subagentModelLocked: true, announceLocked: true, preferRemoteControlLocked: true });
    modelsItem.click();
    await sleep(120);
    const pl = document.querySelector(".cdbx-panel");
    const titles = ["Custom models", "Web search model", "Small / fast model", "Default sub-agent model", "Tell Claude about custom models", "Prefer Remote Control in new sessions"];
    ok(titles.every((t) => { const r = rowOf(pl, t); return !!r.querySelector(".cdbx-lock") && r.querySelector(".cdbx-row-aside .cdbx-switch, .cdbx-row-aside select").disabled; }),
       "locked in the .jsonc: every row says so and its control is disabled");
    ok(!pl.querySelector(".cdbx-models-reload"), "locked switch: no reload button");
    window.__cmConfig = saved;
  }
  // Reset this page, and the whole flow back to a redrawn page.
  {
    fakeReset({}, { ok: true, results: [{ label: "Web search model", state: "done" }], backupDir: "/home/u/.config/Claude/extra-backups/x" });
    btn(document.querySelector(".cdbx-panel"), "Reset this page").click();
    await sleep(120);
    const pz = document.querySelector(".cdbx-panel");
    ok(window.__resetCalls.join() === "preview:models,apply:models:t1" && /^Reset\./.test(noticeText(pz, "reset")) && !!pz.querySelector(".cdbx-models-status"),
       "Reset this page resets kind models and redraws: " + window.__resetCalls.join());
  }
  // A deep link opens the row.
  {
    window.__cdbExtraOpen("models", "background");
    await sleep(120);
    ok(document.activeElement === sect(document.querySelector(".cdbx-panel"), "background").firstElementChild, "a deep link to the section lands on it");
  }
  // Nothing configured: the switch cannot turn on, and says why.
  window.__cmConfig = Object.assign({}, window.__cmConfig, { enabled: false, configured: false, models: 0, providers: [], webSearch: "", searchConflict: "", announceText: "" });
  modelsItem.click();
  await sleep(120);
  {
    const p3 = document.querySelector(".cdbx-panel");
    const sw = status().querySelector(".cdbx-switch");
    ok(!!sw && sw.disabled && /Add a provider and a model first/.test(sw.title) && rowState(status()) === "Off - no model yet",
       "empty: the switch is disabled and says what is missing: " + rowState(status()));
    ok(!p3.querySelector(".cdbx-models-reload") && !noticeText(p3, "routing"), "empty: no reload button, no notice");
    ok(!p3.querySelector(".cdbx-models-card") && /None yet\./.test(sect(p3, "providers").textContent) && !!p3.querySelector(".cdbx-models-add-provider") &&
       Array.from(p3.querySelectorAll(".cdbx-sec-t")).map((t) => t.textContent)[1] === "Providers",
       "empty: Add a provider sits under Providers, before the app-wide choices");
    textBudget(p3, "Models, empty", 220);
  }
  // 3P mode: said before anybody switches on; a switch that is on can be put off.
  {
    const was = window.__cmConfig, blocked = { kind: "3p" };
    for (const [cfg, off, state] of [[{ configured: true, enabled: false, models: 1, blocked: blocked }, true, "Off - not available in 3P mode"],
      [{ configured: true, enabled: true, models: 1, blocked: blocked }, false, "On - not available in 3P mode"]]) {
      window.__cmConfig = Object.assign({}, was, cfg);
      modelsItem.click();
      await sleep(120);
      const p = document.querySelector(".cdbx-panel"), sw = status().querySelector(".cdbx-switch");
      ok(/^Custom models do not work in 3P mode Your 3P provider serves every model here; choose them in Deployment\./.test(noticeText(p, "routing")) && /Test and Fetch models, but no session uses/.test(noticeText(p, "routing")),
         "3P mode, " + state + ": the notice is there from the start: " + noticeText(p, "routing"));
      ok(sw.disabled === off && rowState(status()) === state && (!off || sw.title === "Custom models do not work in 3P mode"), "3P mode: the switch: " + rowState(status()) + (sw.disabled ? ", blocked: " + sw.title : ", can be put off"));
      window.__customModelsState = { ok: true, enabled: cfg.enabled, configured: true, models: 1, providers: [], blocked: blocked, routing: { ok: false, reason: "" } };
      ourItems()[1].click();
      await sleep(120);
      const cs = rowOf(document.querySelector(".cdbx-panel"), "Custom models");
      ok(cs.querySelector(".cdbx-switch").disabled === off && rowState(cs) === state, "  and the Community row says the same: " + rowState(cs));
    }
    for (const [kind, want] of [["env", /Claude's own environment already sends Code sessions to another gateway or cloud provider; unset that before you start Claude\.$/],
      ["settings", /Your Claude Code settings file already sends Code sessions to another gateway or cloud provider; remove that from its "env" section\.$/], ["later", /Another gateway is configured\.$/]]) {
      window.__cmConfig = Object.assign({}, was, { configured: true, enabled: false, blocked: { kind: kind }, routing: { ok: false, reason: "" } });
      modelsItem.click();
      await sleep(120);
      const said = noticeText(document.querySelector(".cdbx-panel"), "routing");
      ok(/^These models are not listed right now /.test(said) && want.test(said) && !status().querySelector(".cdbx-switch").disabled, "another gateway (" + kind + "): said while it is still off, the switch stays usable: " + said);
    }
    window.__cmConfig = Object.assign({}, was, { configured: true, enabled: true, blocked: { kind: "env" }, routing: { ok: false, reason: "another gateway is configured: ANTHROPIC_BASE_URL points to https://gw.example in the app's environment" } });
    modelsItem.click();
    await sleep(120);
    ok(/ANTHROPIC_BASE_URL points to https:\/\/gw\.example/.test(noticeText(document.querySelector(".cdbx-panel"), "routing")), "switched on: main's own reason, with the address");
    window.__cmConfig = was;
    window.__customModelsState = null;
  }
  // A configuration that cannot be read, and an older preload.
  {
    const real = window.cdbExtra.customModelsConfig;
    window.cdbExtra.customModelsConfig = function () { return Promise.resolve({ ok: false, error: "no handler" }); };
    modelsItem.click();
    await sleep(80);
    let pe = document.querySelector(".cdbx-panel");
    ok((pe.querySelector(".cdbx-error") || {}).textContent === "The configuration is unavailable: no handler" && !!btn(pe, "Reset all Extra settings"),
       "a failed read says why, and the footer stays");
    delete window.cdbExtra.customModelsConfig;
    modelsItem.click();
    await sleep(80);
    pe = document.querySelector(".cdbx-panel");
    ok(/preload does not expose the custom models bridge/.test((pe.querySelector(".cdbx-error") || {}).textContent), "an older preload says to reinstall");
    window.cdbExtra.customModelsConfig = real;
  }
}

// The three chat switches of issue #351 and the preset editor. What the page sends is
// kept in window.__chatPayloads and goes through the real bridge into the real main
// handlers further down ([chat-pipeline]).
async function chatRows(open, hidden) {
  const NAMES = { "Read replies aloud": "autoRead", "Export a chat": "chatExport", "Instruction presets": "prefsPresets" };
  const sent = function () { return JSON.stringify(window.__chatPayloads); };
  const det = function (p, title) { return rowOf(p, title).querySelector(".cdbx-foldbody").textContent; };
  window.__chatPayloads = [];
  let p = await open(80);
  for (const title of Object.keys(NAMES)) {
    const s = p.querySelector('.cdbx-switch[aria-label="' + title + '"]');
    ok(!!s && s.getAttribute("aria-checked") === "false" && !s.disabled && sect(p, "chat").contains(s), title + ": in the Chat section, off by default");
    if (!s) continue;
    s.click(); await sleep(40);
    ok(sent() === JSON.stringify([[NAMES[title] + "Set", true]]) && s.getAttribute("aria-checked") === "true" && /^On/.test(rowState(rowOf(p, title))), title + ": on sends true once: " + sent());
    s.click(); await sleep(40);
    ok(sent() === JSON.stringify([[NAMES[title] + "Set", true], [NAMES[title] + "Set", false]]) && rowState(rowOf(p, title)).indexOf("Off") === 0, title + ": off sends false");
    window.__chatLog = (window.__chatLog || []).concat(window.__chatPayloads);
    window.__chatPayloads = [];
    ok(!rowOf(p, title).querySelector(".cdbx-tag") && /signed-in claude\.ai account/.test(det(p, title)) && /pop-out windows/.test(det(p, title)), title + ": no Restart tag; Details name the account and the pop-outs");
  }
  ok(/Cowork replies are not read in this version/.test(det(p, "Read replies aloud")) && /only the reply that ends the whole turn/.test(det(p, "Read replies aloud")) &&
     /stopped, or that was refused, failed or cut off/.test(det(p, "Read replies aloud")) && /not Code or Cowork sessions/.test(det(p, "Export a chat")) &&
     /remembers your last choice\. Resetting this page does not clear that/.test(det(p, "Export a chat")) && /on all your devices/.test(det(p, "Instruction presets")) &&
     /no passwords or keys/.test(det(p, "Instruction presets")) && /keeps your presets/.test(det(p, "Instruction presets")), "Details state the limits");

  // --- changed elsewhere, for example by the key: the event of the chat page helper
  const stateOf = function () { return Object.keys(NAMES).map(function (t) { return rowState(rowOf(p, t)).split(" ")[0] + ":" + rowOf(p, t).querySelector(".cdbx-switch").getAttribute("aria-checked"); }).join(); };
  const fire = async function () { window.dispatchEvent(new CustomEvent("cdb-chat-refresh", { detail: "auto-read" })); await sleep(40); };
  const chatReads = function () { return window.__chatReads; };
  window.__chatOn = { autoRead: true, chatExport: true, prefsPresets: true };
  ok(stateOf() === "Off:false,Off:false,Off:false", "a change in main alone does not reach the rows: " + stateOf());
  await fire();
  ok(stateOf() === "On:true,On:true,On:true" && sent() === "[]", "the event: the three rows follow, nothing is written: " + stateOf());
  window.__presets = [{ name: "x", text: "y" }]; window.__chatOn = {};
  await fire();
  ok(stateOf() === "Off:false,Off:false,Off:false" && rowState(rowOf(p, "Instruction presets")) === "Off - 1 preset", "and back, with the number of presets");
  window.__presets = []; await fire();
  ok(window.__refreshHeard === 1, "one listener: " + window.__refreshHeard);
  let was = chatReads(); await fire();
  ok(chatReads() === was + 3, "one event reads the three switches once each: " + (chatReads() - was));
  p = await open(80); was = chatReads(); await fire();
  ok(chatReads() === was + 3, "the page drawn again listens once, the one before no more: " + (chatReads() - was));
  document.getElementById("row-account").click(); await sleep(20);
  was = chatReads(); await fire();
  ok(!document.querySelector(".cdbx-panel") && chatReads() === was && window.__refreshHeard === 0, "with the page gone the event does nothing and nobody listens: " + window.__refreshHeard);
  p = await open(80);
  {
    // The event while a switch saves: it stays busy and focused, and ends at the new value.
    const s = p.querySelector('.cdbx-switch[aria-label="Export a chat"]'), real = window.cdbExtra.chatExportSet;
    window.cdbExtra.chatExportSet = function (v) { return sleep(100).then(function () { return real(v); }); };
    window.__chatPayloads = [];
    s.focus(); s.click(); await sleep(10);
    await fire();
    const during = s.getAttribute("aria-busy") === "true" && !s.disabled && document.activeElement === s;
    s.click(); await sleep(150);
    ok(during && s.getAttribute("aria-checked") === "true" && !s.hasAttribute("aria-busy") && document.activeElement === s && sent() === JSON.stringify([["chatExportSet", true]]), "the event while a switch saves: still busy and focused, one write, the new value: " + sent());
    window.cdbExtra.chatExportSet = real;
    s.click(); await sleep(40);
    window.__chatPayloads = [];
  }

  // --- the editor
  const T = "Instruction presets";
  const row = function () { return rowOf(p, T); };
  const box = function () { return row().querySelector(".cdbx-presets"); };
  const said = function () { return box().querySelector(".cdbx-said").textContent; };
  const names = function () { return Array.from(box().querySelectorAll(".cdbx-preset-name")).map(function (n) { return n.textContent; }).join("|"); };
  const click = async function (text, ms) { const b = btn(box(), text); if (b) b.click(); await sleep(ms || 40); return !!b; };
  const fill = function (name, text) { box().querySelector("input").value = name; box().querySelector("textarea").value = text; };
  const editOf = function (name) { return box().querySelector('button[aria-label="Edit preset ' + name + '"]'); };
  const opener = btn(row(), "Edit presets");
  ok(!!opener && box().hidden && opener.getAttribute("aria-expanded") === "false" && opener.getAttribute("aria-controls") === box().id && rowState(row()) === "Off - no presets yet", "the editor is folded, the state counts the presets: " + rowState(row()));
  const reads = window.__presetReads;
  opener.click(); await sleep(40);
  ok(!box().hidden && opener.getAttribute("aria-expanded") === "true" && window.__presetReads === reads + 1 && /No presets yet\./.test(box().textContent) && sent() === "[]", "opening reads the list and saves nothing");
  await click("Add preset");
  namesContract(sect(p, "chat"), "Chat section with the preset form");
  ok(document.activeElement === box().querySelector("input") && box().querySelector("input").value === "" && box().querySelector("textarea").value === "", "Add preset: an empty form with the focus in Name");
  fill("  Short ", "Be brief.\n\u00fc");
  await click("Save preset");
  ok(sent() === JSON.stringify([["prefsPresetsSave", { was: "", wasText: "", name: "Short", text: "Be brief.\n\u00fc" }]]) && names() === "Short" && rowState(row()) === "Off - 1 preset", "a new one: name, text, no old name; the state follows: " + sent());
  ok(document.activeElement === editOf("Short"), "and the focus is on its Edit button");
  await click("Add preset"); fill("Short", "x"); await click("Save preset");
  ok(/^Could not save the preset: this name is used twice$/.test(said()) && box().querySelector("textarea").value === "x", "a refusal keeps the form and says why: " + said());
  fill("<img src=x onerror=window.__xss=9>", ""); await click("Save preset");
  ok(names() === "Short|<img src=x onerror=window.__xss=9>" && !box().querySelector("img") && window.__xss !== 9 && /clears the text/.test(box().textContent), "a name is text, an empty text says what it does");
  editOf("Short").click(); await sleep(20);
  ok(box().querySelector("input").value === "Short" && box().querySelector("textarea").value === "Be brief.\n\u00fc", "Edit fills the form");
  fill("Brief", "Be very brief."); await click("Save preset");
  ok(JSON.stringify(window.__chatPayloads.slice(-1)[0]) === JSON.stringify(["prefsPresetsSave", { was: "Short", wasText: "Be brief.\n\u00fc", name: "Brief", text: "Be very brief." }]) && names().indexOf("Brief|") === 0, "a change carries the old name, the place stays");
  editOf("Brief").click(); await sleep(20); fill("Nope", "nope"); const before = sent(); await click("Cancel");
  ok(sent() === before && names().indexOf("Brief|") === 0 && document.activeElement === editOf("Brief"), "Cancel sends nothing and goes back");
  await click("Delete", 20);
  ok(sent() === before, "the first click on Delete only arms it");
  const armed = btn(box(), "Click again to delete");
  namesContract(sect(p, "chat"), "Chat section with the preset list");
  ok(!!armed && document.getElementById(armed.getAttribute("aria-describedby")).textContent === "Brief", "and says for which preset");
  if (armed) armed.click();
  await sleep(40);
  ok(!!armed && JSON.stringify(window.__chatPayloads.slice(-1)[0]) === '["prefsPresetsDelete","Brief","Be very brief."]' && names().indexOf("Brief") < 0 && document.activeElement === btn(box(), "Add preset"), "the second deletes it");

  // --- the account's current text: one read, nothing written there
  const realFetch = window.fetch, asked = [];
  const answer = function (status, body) { window.fetch = function (u, o) { asked.push([u, o.method, o.body]); return Promise.resolve(new Response(typeof body === "string" ? body : JSON.stringify(body), { status: status })); }; };
  const SAVE = "Save current text as preset", n0 = window.__chatPayloads.length;
  answer(200, { conversation_preferences: "Answer in German.", cowork_instructions_union: true });
  await click(SAVE);
  ok(JSON.stringify(asked) === '[["/api/account_profile","GET",null]]' && box().querySelector("textarea").value === "Answer in German." && box().querySelector("input").value === "" && window.__chatPayloads.length === n0, "it reads the account once with GET, fills the form and saves nothing yet: " + JSON.stringify(asked));
  await click("Save preset");
  ok(/a preset needs a name$/.test(said()) && !!box().querySelector("textarea"), "no name: refused");
  fill("Mine", box().querySelector("textarea").value); await click("Save preset");
  ok(JSON.stringify(window.__chatPayloads.slice(-1)[0]) === JSON.stringify(["prefsPresetsSave", { was: "", wasText: "Answer in German.", name: "Mine", text: "Answer in German." }]) && /\|Mine$/.test(names()), "named and saved");
  await click(SAVE);
  ok(said() === 'This text is saved already, as "Mine".' && !box().querySelector("textarea"), "the same text again: says where it is");
  for (const [status, body, want] of [[200, { conversation_preferences: null }, "Your Instructions for Claude are empty."], [404, {}, "Your Instructions for Claude are empty."],
    [500, {}, "Could not read your instructions: claude.ai answered with HTTP 500."], [200, {}, "Could not read your instructions: claude.ai sent them in an unknown form."],
    [200, "<html>", "Could not read your instructions: claude.ai sent them in an unknown form."]]) {
    answer(status, body); await click(SAVE);
    ok(said() === want && !box().querySelector("textarea"), "HTTP " + status + " " + JSON.stringify(body) + ": " + said());
  }
  window.fetch = function () { return Promise.reject(new TypeError("offline")); };
  await click(SAVE);
  ok(said() === "Could not read your instructions: claude.ai could not be reached.", "offline: " + said());
  ok(asked.every(function (a) { return a[1] === "GET"; }), "never anything but GET");
  window.fetch = realFetch;
  keyboardContract(p, "Community with the preset editor open");
  await type("Mine");
  ok(shownRows(p).join("|") === T, "the search finds the row by a preset's name: " + shownRows(p).join("|"));
  await type("");
  window.__chatLog = window.__chatLog.concat(window.__chatPayloads);

  // --- the file changes behind the page (these calls stay out of the pipeline)
  const html = "<img src=x onerror=window.__xss=9>";
  const keep = window.__presets;
  window.__presets = [{ name: "A", text: "a" }, { name: "B", text: "b" }];
  btn(row(), "Hide presets").click(); btn(row(), "Edit presets").click(); await sleep(40);
  editOf("A").click(); await sleep(20);
  fill("A", "mine"); window.__presets[0].text = "theirs"; await click("Save preset");
  ok(/Nothing was saved: this preset was changed elsewhere in the meantime\. Save preset now replaces that text, Cancel shows it\./.test(said()) && box().querySelector("textarea").value === "mine" && window.__presets[0].text === "theirs", "changed elsewhere: refused, what was typed stays: " + said());
  await click("Cancel"); editOf("A").click(); await sleep(20);
  ok(box().querySelector("textarea").value === "theirs", "Cancel leads to the newer text");
  fill("A", "mine"); window.__presets[0].text = "theirs 2"; await click("Save preset"); await click("Save preset");
  ok(window.__presets[0].text === "mine" && names() === "A|B" && said() === "", "the second Save preset replaces it, knowingly");
  editOf("A").click(); await sleep(20); fill("A", "mine 2"); window.__presets.shift(); await click("Save preset");
  ok(/no longer in the file\. Save preset now adds it as a new one\./.test(said()) && box().querySelector("textarea").value === "mine 2", "gone elsewhere: says so and keeps the text");
  await click("Save preset");
  ok(names() === "B|A" && window.__presets[1].text === "mine 2", "and adds it on the next press");
  window.__presetStale = true; await click("Add preset"); fill("C", "c"); await click("Save preset");
  ok(/the file was changed elsewhere in the meantime\. Try again\./.test(said()) && box().querySelector("input").value === "C", "another change of the file: try again");
  window.__presetStale = false; await click("Save preset");
  ok(names() === "B|A|C", "which works");
  window.__presets[0].text = "theirs"; await click("Delete", 20); await click("Click again to delete");
  ok(window.__presets.length === 3 && /^Nothing was deleted: the presets were changed elsewhere/.test(said()) && names() === "B|A|C" && /6 characters/.test(box().textContent), "Delete is refused too, with the list of now: " + said());
  window.__presetTwin = { name: "B", text: "the other B" }; await click("Delete", 20); await click("Click again to delete");
  ok(/The file has another preset with this name; it is shown now/.test(said()) && window.__presets.some(function (x) { return x.text === "the other B"; }), "a name written twice into the file: says why it is still there: " + said());
  window.__presets = keep; window.__chatPayloads = [];

  // --- the event after the editor was used: the file counts, not the editor's last answer
  window.__presets = [{ name: "Elsewhere", text: "e" }]; await fire();
  ok(/ - 1 preset$/.test(rowState(row())), "the number of presets follows a change made elsewhere, also after the editor saved: " + rowState(row()));
  window.__presets = keep;

  // --- a stored form nobody knows
  window.__presetExtra = { problem: "\"preferencePresets\" in claude-desktop-extra.json has an unknown form. Fix or remove it there first; this page changes nothing until then.", presets: [], leftOut: 1 };
  p = await open(80);
  btn(row(), "Edit presets").click(); await sleep(40);
  ok(row().querySelector(".cdbx-switch").disabled && /has an unknown form/.test(row().querySelector(".cdbx-switch").title) && rowState(row()) === "Off - cannot be read" && box().querySelector(".cdbx-one").textContent === window.__presetExtra.problem && !box().querySelector("button"), "an unknown form: the reason, no switch, no buttons: " + rowState(row()));
  window.__presetExtra = null;
  p = await open(80);
  await type("Mine");
  ok(shownRows(p).join("|") === T && box().hidden, "a preset's name is found before the editor was opened: " + shownRows(p).join("|"));
  await type("");

  // --- set by hand, left-out entries, another platform
  window.__presetExtra = { lockedByJsonc: true, enabled: true, leftOut: 2 };
  p = await open(80);
  btn(row(), "Edit presets").click(); await sleep(40);
  ok(row().querySelector(".cdbx-switch").disabled && !!row().querySelector(".cdbx-lock") && names() === html + "|Mine" && !box().querySelector("button") &&
     /2 entries in the file cannot be used/.test(box().textContent), "a .jsonc value: the list can be read, nothing can be changed, left-out entries are counted");
  window.__presetExtra = null;
  window.__chatLinux = "the chat features are Linux only";
  p = await open(80);
  ok(Object.keys(NAMES).every(function (t) { return hidden(p, t); }), "win32: all three hide");
  window.__chatLinux = "";
}

async function shortcutsPanel(featuresItem, shortcutsItem) {
  // Verify the Community inline link navigates to Settings -> Extra -> Custom Shortcuts.
  featuresItem.click();
  await sleep(120);
  {
    const fpanel = document.querySelector(".cdbx-panel");
    const link = fpanel && Array.from(fpanel.querySelectorAll(".cdbx-link"))
      .find(function (b) { return b.textContent === "Settings > Extra > Custom Shortcuts"; });
    ok(!!link, "Community renders the Custom Shortcuts deep link");
    if (link) {
      link.click();
      await sleep(120);
      const hp = document.querySelector(".cdbx-panel .cdbx-h1");
      ok(!!hp && hp.textContent === "Custom Shortcuts",
         "clicking the Community link opens the Custom Shortcuts panel");
    }
  }

  // Not stored yet: a fresh, unbound page.
  window.__hold = null;
  shortcutsItem.click();
  await sleep(140);
  const panel = await frameContract("Custom Shortcuts", ["Saved by this page=claude-desktop-extra.json", "Your own overrides=claude-desktop-extra.jsonc"]);
  if (!panel) return;
  headlineContract(panel, "Custom Shortcuts page");
  // Previous and Next own message, Export chat and Read replies aloud on/off (#351):
  // 307 measured here, 361 with the Quick write keys, 374 while those are not known yet.
  textBudget(panel, "Custom Shortcuts", 400);
  ok(panel.querySelector(".cdbx-lead").textContent === "Set your own keys for voice, Read aloud, chats, Send now, Quick write and stopping Claude.", "the lead");
  ok(Array.from(panel.querySelectorAll(".cdbx-sec-t")).map(function (n) { return n.textContent; }).join("|") === "Custom shortcuts|Actions|Global keys on this desktop",
     "sections without the adapter: " + Array.from(panel.querySelectorAll(".cdbx-sec-t")).map(function (n) { return n.textContent; }).join("|"));
  ok(!sect(panel, "global").open && sect(panel, "actions").open, "the compositor part is folded, the actions are open");
  ok(!panel.querySelector(".cdbx-sc-reset, .cdbx-sc-cli-row, .cdbx-h1 ~ .cdbx-sub") && !/Reset all shortcuts/.test(panel.textContent), "no reset button, command list or sub-headline of its own");

  const sw = sect(panel, "switch").querySelector(".cdbx-switch");
  ok(!!sw && sw.getAttribute("aria-checked") === "false" && rowState(rowOf(panel, "Custom shortcuts")) === "Off - no keys set", "master switch starts off: " + rowState(rowOf(panel, "Custom shortcuts")));
  const pills = Array.from(panel.querySelectorAll("[data-keyboard-shortcut-input]"));
  ok(pills.length === 10, "renders 10 shortcut recorder pills (" + pills.length + ")");
  ok(pills.every(function (n) { return n.tabIndex === 0; }) && Array.from(panel.querySelectorAll("button,select,input,summary,a")).every(function (n) { return n.tabIndex === 0 || n.disabled; }), "everything a user can work is in the tab order");
  const cmds = Array.from(sect(panel, "actions").querySelectorAll(".cdbx-cubg-pre")).map(function (n) { return n.textContent; });
  ok(cmds.length === 10 && cmds[0] === "claude-desktop --trigger-shortcut voice-mode" && cmds[5] === "claude-desktop --trigger-shortcut stop-computer-use" &&
     sect(panel, "actions").querySelector('button[aria-label="Copy CLI command for Stop Computer Use"]') !== null,
     "one command with Copy per action, in its Details: " + cmds.length);
  const more = function (title) { return rowOf(panel, title).querySelector(".cdbx-foldbody").textContent; };
  ok(["Previous own message", "Next own message"].every(function (t) { return /For chats only/.test(more(t)) && /leaves the keys to them/.test(more(t)); }) && /inside other text editors/.test(more("Previous own message")) &&
     /needs Export a chat/.test(more("Export chat")) && /For chats only/.test(more("Export chat")) && /flips the switch Read replies aloud/.test(more("Read replies aloud on/off")), "Details of the chat actions state their limits");
  {
    const link = rowOf(panel, "Export chat").querySelector(".cdbx-link");
    ok(!!link && link.textContent === "Settings > Extra > Community", "Export chat links the page with its switch");
    if (link) {
      link.click(); await sleep(120);
      const cp = document.querySelector(".cdbx-panel");
      ok(cp.querySelector("h1").textContent === "Community" && sect(cp, "chat").contains(document.activeElement), "and opens it at the Chat section");
      // The rest of this function reads the page it already holds.
      shortcutsItem.click(); await sleep(140);
      return shortcutsRest(document.querySelector(".cdbx-panel"), shortcutsItem);
    }
  }
  return shortcutsRest(panel, shortcutsItem);
}
async function shortcutsRest(panel, shortcutsItem) {
  const caution = function (title) { return rowOf(panel, title).querySelector(".cdbx-caution"); };
  ok(!caution("Cancel Quick write").hidden && !caution("Stop Computer Use").hidden && /^Other apps cannot use this key while it is set\./.test(caution("Stop Computer Use").textContent) && caution("Voice mode in current chat").hidden,
     "the two global-only keys say before recording that other apps lose the key");
  ok(/for example GNOME and niri/.test(rowOf(panel, "Stop Computer Use").textContent) && /It clicks "Send now" on the queued message\./.test(rowOf(panel, "Send queued message now").textContent) &&
     /with a card open/.test(rowOf(panel, "Cancel Quick write").textContent), "Details keep what left the one sentence");
  const desk = sect(panel, "global").querySelector(".cdbx-row");
  ok(desk.querySelector(".cdbx-title-t").textContent === "XFCE (X11)" && /In-app and global keys both work here\./.test(desk.textContent) && /X11 \(XFCE\) - both/.test(desk.textContent) &&
     /bindsym Ctrl\+Alt\+J exec claude-desktop --trigger-shortcut stop-computer-use/.test(desk.textContent) && /Umbriel and Wayfire need a bind/.test(desk.textContent),
     "the desktop row: what works here, main's note and the compositor example");
  const cancelRow = panel.querySelector('[data-sc-action="cancelQuickWrite"]');
  const cancelScope = cancelRow && cancelRow.querySelector(".cdbx-sc-scope");
  ok(!!cancelScope && cancelScope.disabled && cancelScope.options.length === 1 && cancelScope.value === "global" &&
     /sway gives apps no Global keys/.test(cancelRow.textContent),
     "Cancel Quick write offers Global only and shows the desktop's note");

  // Search: by name, description and bound key.
  await type("newest reply");
  ok(shownRows(panel).join("|") === "Read aloud latest reply", "search finds an action by its description: " + shownRows(panel).join("|"));
  await type("GNOME and niri");
  ok(shownRows(panel).join("|") === "Stop Computer Use" && rowOf(panel, "Stop Computer Use").querySelector("details").open, "search opens Details that match");
  await type("");

  // The footer's reset: nothing stored, then the engine's own flow.
  fakeReset({ nothing: true }, { ok: true });
  shortcutsItem.click(); await sleep(140);
  const p2 = document.querySelector(".cdbx-panel");
  btn(p2, "Reset this page").click(); await sleep(60);
  ok(window.__resetCalls.join("|") === "preview:shortcuts" && /Nothing to reset\./.test(p2.querySelector(".cdbx-foot").textContent), "Reset this page asks the engine for this page: " + window.__resetCalls.join("|"));
  fakeReset({}, { ok: true, results: [{ label: "Your shortcuts", state: "done" }, { label: "Quick write keys", state: "waiting", reason: "GNOME now asks about the Quick write keys." }], pending: true });
  btn(p2, "Reset this page").click(); await sleep(150);
  ok(/Quick write keys: GNOME now asks/.test(noticeText(document.querySelector(".cdbx-panel"), "reset")), "GNOME's pending question is reported as waiting");
  realReset();
  shortcutsItem.click(); await sleep(140);
  {
    const p3 = document.querySelector(".cdbx-panel");
    const read = window.cdbExtra.customShortcutsRead;
    delete window.cdbExtra.customShortcutsRead;
    shortcutsItem.click(); await sleep(100);
    let p4 = document.querySelector(".cdbx-panel");
    ok(/preload does not expose the custom shortcuts bridge/.test(p4.textContent) && !p4.querySelector(".cdbx-row"), "an old preload gets one line");
    window.cdbExtra.customShortcutsRead = function () { return Promise.resolve({ ok: false, error: "nope" }); };
    shortcutsItem.click(); await sleep(100);
    p4 = document.querySelector(".cdbx-panel");
    ok(/Custom shortcuts unavailable: nope/.test(p4.textContent) && !p4.querySelector(".cdbx-row"), "a failed read says so");
    window.cdbExtra.customShortcutsRead = read;
  }
  shortcutsItem.click(); await sleep(140);
  {
  const panel = document.querySelector(".cdbx-panel");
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
  const swAfter = sect(panel, "switch").querySelector(".cdbx-switch");
  ok(!!voicePillAfter && voicePillAfter.querySelector(".cdbx-sc-pill-text").textContent === "Ctrl+Shift+V" &&
     !voicePillAfter.classList.contains("cdbx-sc-recording") &&
     swAfter && swAfter.getAttribute("aria-checked") === "true",
     "valid chord updates pill text to Ctrl+Shift+V and turns custom shortcuts on");
  ok(rowState(rowOf(panel, "Custom shortcuts")) === "On - 1 key set", "the switch row says how many keys are set: " + rowState(rowOf(panel, "Custom shortcuts")));
  await type("ctrl+shift+v");
  ok(shownRows(panel).join("|") === "Voice mode in current chat", "search finds an action by its bound key: " + shownRows(panel).join("|"));
  await type("");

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

  // A conflict stays visible, a registered key is a short fact; a locked key shows the lock line.
  {
    const st = window.__scState;
    const redraw = async function () {
      shortcutsItem.click(); await sleep(140);
      return rowOf(document.querySelector(".cdbx-panel"), "Voice mode in current chat");
    };
    const was = st.enabled;
    st.enabled = true; st.actions[0].accelerator = "Ctrl+Alt+V"; st.actions[0].scope = "global"; st.actions[0].globalStatus = { registered: true };
    let voice = await redraw();
    ok(rowState(voice) === "Global key registered" && !voice.querySelector(".cdbx-sc-warn"), "a registered global key: " + rowState(voice));
    st.actions[0].globalStatus = { registered: false, reason: "in-use" };
    voice = await redraw();
    ok(rowState(voice) === "" && /refused/.test(voice.querySelector(".cdbx-sc-warn").textContent) && !voice.querySelector("details").contains(voice.querySelector(".cdbx-sc-warn")), "a conflict is visible without opening Details");
    st.actions[0].locked = true;
    voice = await redraw();
    const lock = voice.querySelector(".cdbx-lock");
    ok(!!lock && /^Set in your overrides file\./.test(lock.textContent) && voice.querySelector(".cdbx-sc-pill").getAttribute("aria-disabled") === "true" &&
       !voice.querySelector(".cdbx-sc-clear") && !/locked in/.test(voice.textContent), "a locked action shows the lock line");
    st.enabled = was; st.actions[0].locked = false; st.actions[0].accelerator = ""; st.actions[0].scope = "app"; st.actions[0].globalStatus = null;
    await redraw();
  }

  // Flip switch back off so default state stays clean for subsequent checks.
  const swReset = sect(document.querySelector(".cdbx-panel"), "switch").querySelector(".cdbx-switch");
  if (swReset && swReset.getAttribute("aria-checked") === "true") {
    swReset.click();
    await sleep(60);
  }
  }
}

// The section "Quick write keys" (issue #394). window.__hold is what main's holdState()
// answers; its sentences are tested in test-custom-shortcuts.mjs.
async function holdKeysSection(otherItem, shortcutsItem) {
  const row = function (id, key, more) { return Object.assign({ id: id, title: { dictate: "Dictate", talk: "Speak", card: "Type" }[id], key: key, isDefault: true, own: false, draft: false, locked: false, editable: true, canReset: false, note: "Hold this key.", error: "" }, more); };
  const base = function (more) { return Object.assign({ provider: "extra", desktop: "sway", editable: true, confirm: false, line: "", asking: false, dirty: false, message: null, looked: true, rows: [row("dictate", "Right Ctrl"), row("talk", "Right Ctrl + Right Shift"), row("card", "Right Alt")] }, more); };
  const show = async function (hold) { window.__hold = hold; otherItem.click(); await sleep(60); shortcutsItem.click(); await sleep(100); return document.querySelector(".cdbx-panel"); };
  const at = function (id) { return document.querySelector('[data-sc-action="hold-' + id + '"]'); };
  const holdRows = '[data-sc-action^="hold-"]';
  const resetBtn = function () { return btn(document.querySelector(".cdbx-panel"), "Reset this page"); };
  const pill = function (id) { return at(id).querySelector(".cdbx-sc-pill"); };
  const text = function (id) { return at(id).querySelector(".cdbx-sc-pill-text").textContent; };
  const err = function (id) { const e = at(id).querySelector(".cdbx-sc-err, .cdbx-sc-warn"); return e.style.display === "none" ? "" : e.textContent; };
  const key = function (type, k, code, more) { const ev = new KeyboardEvent(type, Object.assign({ key: k, code: code, bubbles: true, cancelable: true }, more)); (document.activeElement || document.body).dispatchEvent(ev); return ev; };
  const tap = function (k, code) { key("keydown", k, code); key("keyup", k, code); };

  let panel = await show(null);
  ok(!!panel && !panel.querySelector(holdRows) && !sect(panel, "hold"), "no adapter: no Quick write rows");
  panel = await show(base());
  ok(Array.from(panel.querySelectorAll(".cdbx-sec-t")).some(function (n) { return n.textContent === "Quick write keys"; }) && text("dictate") === "Right Ctrl (default)" && pill("card").getAttribute("aria-label") === "Quick write key for Type: Right Alt (default)",
     "three rows with the key in use, the default marked, a name for screen readers");
  // 361 measured with the four chat actions of #351.
  textBudget(panel, "Custom Shortcuts with Quick write keys", 400);
  ok(rowOf(panel, "Dictate").querySelector(".cdbx-one").textContent.indexOf("Hold this key and speak; Claude types what you say.") === 0 &&
     rowOf(panel, "Speak").textContent.indexOf("rewrite the text you selected") >= 0 && /AltGr/.test(rowOf(panel, "Type").textContent), "one sentence per key, the rest in Details");
  ok(sect(panel, "switch").querySelector(".cdbx-switch").getAttribute("aria-checked") === "false" && pill("dictate").getAttribute("tabindex") === "0", "they do not depend on the master switch");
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
  ok(!pill("card").classList.contains("cdbx-sc-recording") && pill("card").getAttribute("aria-disabled") === "true" && /Set in your overrides file\./.test(at("card").textContent), "a locked row does not record");
  at("dictate").querySelector(".cdbx-sc-clear").click(); await sleep(60);
  ok(JSON.stringify(window.__holdCalls) === '[["dictate",""]]', "x: back to the default");
  // Read only and absent.
  await show(base({ provider: "anthropic", editable: false, line: "Anthropic's version runs here.", rows: [row("dictate", "Right Ctrl", { editable: false }), row("talk", "Off", { isDefault: false, editable: false }), row("card", "Right Alt", { editable: false })] }));
  ok(/Anthropic's version runs here/.test(document.querySelector(".cdbx-sc-hold-line").textContent) && document.querySelectorAll(holdRows + ' .cdbx-sc-pill[aria-disabled="true"]').length === 3, "Anthropic's version: the keys, read only, and where they are set");
  panel = await show(base({ provider: "anthropic", editable: false, stored: true, line: "Anthropic's version runs here.", rows: [row("dictate", "Right Ctrl", { editable: false, own: true, canReset: true }), row("talk", "Off", { isDefault: false, editable: false }), row("card", "Right Alt", { editable: false })] }));
  window.__holdCalls = [];
  ok(at("dictate").querySelector(".cdbx-sc-clear").getAttribute("aria-label") === "Remove your own key for Dictate" && !at("card").querySelector(".cdbx-sc-clear"), "a stored key of the user's own can be removed there");
  at("dictate").querySelector(".cdbx-sc-clear").click(); await sleep(60);
  ok(JSON.stringify(window.__holdCalls) === '[["dictate",""]]', "... with the x");
  panel = await show(base({ provider: "none", editable: false, stored: true, line: "Quick write is not available on this desktop.", rows: [] }));
  await show(base({ provider: "none", editable: false, line: "Quick write is not available on this desktop.", rows: [] }));
  ok(!shownRows(document.querySelector(".cdbx-panel")).some(function (t) { return t === "Dictate"; }) && !document.querySelector(holdRows) && /not available on this desktop/.test(document.querySelector(".cdbx-sc-hold-line").textContent), "nobody serves it: one line");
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
  // Notes: a draft and a press-to-toggle desktop show as a short fact, the note is in Details.
  panel = await show(base({ rows: [row("dictate", "F8", { isDefault: false, note: "Not applied yet.", draft: true }), row("talk", "F9", { note: "Press it to start, press it again to stop." }), row("card", "F7")] }));
  ok(rowState(at("dictate")) === "not applied yet" && rowState(at("talk")) === "press to start, press again to stop" && !/AltGr/.test(at("card").textContent), "short facts: " + rowState(at("dictate")) + " / " + rowState(at("talk")));
  // A settings search result names one row.
  {
    const sIn = document.querySelector('input[data-settings-search]');
    const pop = document.body.appendChild(document.createElement("div")), lb = pop.appendChild(document.createElement("div"));
    lb.id = "sc-search-lb"; sIn.setAttribute("aria-controls", lb.id);
    window.__hold = base(); otherItem.click(); await sleep(60);
    sIn.focus(); sIn.value = "Quick write key: Speak"; sIn.dispatchEvent(new Event("input", { bubbles: true })); await sleep(120);
    const hit = Array.from(lb.querySelectorAll(".cdbx-sr-opt")).find(function (n) { return /Quick write key: Speak/.test(n.textContent); });
    ok(!!hit, "the settings search offers the key");
    if (hit) { hit.click(); await sleep(150); ok(!!at("talk") && at("talk").classList.contains("cdbx-flash"), "... and the page flashes its row"); }
    sIn.removeAttribute("aria-controls"); pop.remove();
  }
  // niri: the helper's own default keys, and a step before any key can be held.
  {
    const niri = [row("dictate", "F8"), row("talk", "F9"), row("card", "F7")];
    panel = await show(base({ desktop: "niri", line: window.__niri.step, rows: niri }));
    const line = panel.querySelector(".cdbx-sc-hold-line");
    ok(!!line && line.checkVisibility() && line.textContent === "These keys work once the step in Settings > Desktop app > Quick write is done.", "niri, before the step: it says so above the keys: " + (line && line.textContent));
    ok(["dictate", "talk", "card"].map(text).join() === "F8 (default),F9 (default),F7 (default)" && pill("dictate").getAttribute("tabindex") === "0" && !err("dictate"), "  the helper's keys, and they can be changed");
    niri[1] = row("talk", "F9", { error: window.__niri.clash });
    panel = await show(base({ desktop: "niri", rows: niri }));
    const said = at("talk").querySelector(".cdbx-sc-err");
    ok(said.checkVisibility() && err("talk") === "Speak is on F9, which Stop Computer Use uses too, so only one of them works. Change one of the two." && pill("talk").classList.contains("cdbx-sc-bad") && !err("dictate") && !panel.querySelector(".cdbx-sc-hold-line"),
       "  a default key that another shortcut has: an error on its row: " + err("talk"));
    await type("stop");
    await type("");
    ok(said.checkVisibility(), "  and it stays after a search");
  }
  // The helper is silent, cannot be started, or was given up (#417): main's own answers.
  {
    const S = window.__holdStates, ids = ["dictate", "talk", "card"];
    const line = function (p) { const l = p.querySelector(".cdbx-sc-hold-line"); return l && l.checkVisibility() ? l.textContent : ""; };
    panel = await show(S.silent.holdKeys);
    ok(ids.every(function (id) { return text(id) === "Not known yet" && pill(id).getAttribute("aria-disabled") === "true" && pill(id).getAttribute("aria-label").slice(-15) === ": Not known yet" && /The key is shown once Quick write has started\./.test(at(id).querySelector(".cdbx-rowfold").textContent); }) && !/\(default\)|AltGr/.test(sect(panel, "hold").textContent),
       "no answer yet: three rows \"Not known yet\", read only, no default named, the reason in Details: " + ids.map(text).join());
    ok(line(panel) === "The keys can be changed once Claude has looked at what this desktop can do.", "  and the line above them: " + line(panel));
    // The page's longest state: 374 measured with the four chat actions of #351.
    textBudget(panel, "Custom Shortcuts, keys not known yet", 400);
    // The page was drawn from the silent state; the answer to its second question fills the rows.
    otherItem.click(); await sleep(60);
    const late = window.cdbExtra.customShortcutsHoldRead;
    window.cdbExtra.customShortcutsHoldRead = function () { return Promise.resolve({ ok: true, holdKeys: base({ desktop: "niri", rows: [row("dictate", "F8"), row("talk", "F9"), row("card", "F7")] }) }); };
    shortcutsItem.click(); await sleep(150);
    window.cdbExtra.customShortcutsHoldRead = late;
    ok(ids.map(text).join() === "F8 (default),F9 (default),F7 (default)" && !document.querySelector(".cdbx-sc-hold-line") && pill("dictate").getAttribute("tabindex") === "0", "  the helper's first answer replaces them: " + ids.map(text).join());

    panel = await show(S.broken.holdKeys);
    ok(!panel.querySelector(holdRows) && line(panel) === "Quick write's helper could not be started, so there are no keys to set. Run claude-desktop --diagnose in a terminal to see why.", "the helper cannot be started: one line that says so, no rows: " + line(panel));
    const act = window.__scState.actions.find(function (a) { return a.id === "cancelQuickWrite"; }), note = act.note;
    act.note = S.broken.actions.find(function (a) { return a.id === "cancelQuickWrite"; }).note;
    panel = await show(S.broken.holdKeys);
    ok(/Quick write's helper could not be started, so this action does nothing here\./.test(rowOf(panel, "Cancel Quick write").querySelector(".cdbx-rowfold").textContent) && !/not available on this desktop/.test(panel.textContent), "  the Cancel Quick write row names the same cause, nothing blames the desktop");
    act.note = note;

    panel = await show(S.gaveUp.holdKeys);
    ok(line(panel) === "Quick write is off: wlroots-bridge failed 4 times (gave no answer). Turn Dictate anywhere off and on again, or restart Claude.", "given up: the line says why and what to do: " + line(panel));
    ok(ids.map(text).join() === "Right Ctrl (default),Right Ctrl + Right Shift (default),Right Alt (default)" && !/Apps do not/.test(sect(panel, "hold").textContent) && !ids.some(err), "  the rows keep their keys and claim nothing about other apps");
  }
  // A press on another field takes the focus before its click: a refusal may only go
  // when the button is up, or the page moves under the pointer. Both kinds of rows.
  {
    const mouse = function (n, type) { n.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true })); };
    const topOf = function (n) { return n.getBoundingClientRect().top; };
    const act = function (id) { return document.querySelector('[data-sc-action="' + id + '"]'); };
    const cases = [
      ["Quick write row", function () { return at("dictate"); }, function () { tap("d", "KeyD"); }, function () { return pill("card"); }],
      ["action row", function () { return act("voiceMode"); }, function () { key("keydown", "c", "KeyC", { ctrlKey: true }); }, function () { return act("readAloud").querySelector(".cdbx-sc-pill"); }]
    ];
    for (const c of cases) {
      await show(base());
      const from = c[1](), field = from.querySelector(".cdbx-sc-pill"), msg = from.querySelector(".cdbx-sc-err"), to = c[3]();
      const shown = function () { return msg.checkVisibility() && !!msg.textContent; };
      const refuse = async function () { field.focus(); field.click(); await sleep(10); c[2](); await sleep(60); };
      await refuse();
      const y = topOf(to);
      mouse(to, "mousedown"); to.focus({ preventScroll: true });
      ok(shown() && topOf(to) === y, c[0] + ": the refusal stays while the button is down, nothing moves");
      mouse(to, "mouseup"); mouse(to, "click");
      ok(!shown() && topOf(to) < y && !field.classList.contains("cdbx-sc-bad") && to.classList.contains("cdbx-sc-recording") && !field.classList.contains("cdbx-sc-recording"), c[0] + ": the one click records in the other field, the refusal is gone");
      key("keydown", "Escape", "Escape"); await sleep(20);
      await refuse(); field.blur();
      ok(!shown(), c[0] + ": leaving without the mouse takes the refusal away at once");
    }
    // Storing a key fills the rows again: the page stays where the user is.
    await show(base());
    const scroller = document.querySelector(".cdbx-panel .cdbx-scroll");
    scroller.scrollTop = 1e6;
    const was = scroller.scrollTop, old = pill("talk");
    await record("talk", function () { tap("F10", "F10"); });
    ok(was > 100 && pill("talk") !== old && scroller.scrollTop === was, "a stored key keeps the scroll position: " + was + " -> " + scroller.scrollTop);
  }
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
  const reopen = async function () {
    document.getElementById("row-account").click();
    await sleep(30);
    flagsItem.click();
    await sleep(120);
    return document.querySelector(".cdbx-panel");
  };
  const restartHidden = (p) => !btn(p.querySelector(".cdbx-head"), "Restart now") || btn(p.querySelector(".cdbx-head"), "Restart now").hidden;
  const idsIn = (p, id) => Array.from(sect(p, id).querySelectorAll(".cdbx-row")).filter(function (r) { return !r.hidden; })
    .map(function (r) { return r.querySelector(".cdbx-title-t").textContent; }).join(",");
  const inSect = (p, s, title) => rowOf(sect(p, s), title);
  const badge = (p, s) => sect(p, s).querySelector(".cdbx-sec-n").textContent;
  const openSect = async function (p, s) { sect(p, s).querySelector("summary").click(); await sleep(40); };
  const openSectOff = openSect;

  flagsItem.click();
  await sleep(140);
  let panel = await frameContract("Anthropic", ["Saved by this page=claude-desktop-extra.json", "Your own overrides=claude-desktop-extra.jsonc"]);
  if (!panel) return;
  ok(panel.querySelector(".cdbx-lead").textContent === "Anthropic's hidden feature switches; change one only if you know what it does.", "Anthropic: the lead sentence");
  ok(!!btn(panel, "Reset this page") && !!btn(panel, "Reset all Extra settings"), "Anthropic: both reset buttons");
  ok(!noticeText(panel, "restart") && restartHidden(panel), "Anthropic: no restart notice while nothing is pending");
  ok(!panel.querySelector('.cdbx-switch[aria-label="open files with Ctrl+P from a quick-open box over the Files panel"]'), "Anthropic: our own switches stayed behind in Community");

  // --- the default view
  ok(Array.from(panel.querySelectorAll(".cdbx-sect")).map(function (s) { return s.getAttribute("data-cdbx-section") + ":" + s.open; }).join() ===
     "overrides:true,switches:false,values:false", "Anthropic: overrides first and open, the catalogue closed");
  ok(badge(panel, "overrides") === "0" && badge(panel, "switches") === "2" && badge(panel, "values") === "1", "Anthropic: counts: " + [badge(panel, "overrides"), badge(panel, "switches"), badge(panel, "values")]);
  ok(/None\. Every flag follows your account\./.test(sect(panel, "overrides").textContent) && !panel.querySelector(".cdbx-row"), "Anthropic: no override, and no catalogue row is drawn yet");
  textBudget(panel, "Anthropic, default view", 80, ".cdbx-notices");
  keyboardContract(panel, "Anthropic");

  // --- opening a section draws its rows
  await openSect(panel, "switches");
  await openSect(panel, "values");
  ok(idsIn(panel, "switches") === "1001,1002" && idsIn(panel, "values") === "1003", "Anthropic: opened, the catalogue draws: " + idsIn(panel, "switches") + " / " + idsIn(panel, "values"));
  const first = inSect(panel, "switches", "1001");
  ok(/not in your account/.test(rowState(first)), "Anthropic: a flag the account does not carry says so: " + rowState(first));
  ok(first.querySelector(".cdbx-one").textContent.indexOf("Cowork sandbox sessions on the desktop.") === 0, "Anthropic: the note is the row's sentence");
  ok(inSect(panel, "switches", "1002").querySelector(".cdbx-switch").getAttribute("aria-checked") === "true", "Anthropic: a flag the account has on renders on");
  const valueRow = inSect(panel, "values", "1003");
  ok(!!valueRow.querySelector(".cdbx-value") && !valueRow.querySelector(".cdbx-switch") && /value flag, read-only here/.test(rowState(valueRow)),
     "Anthropic: a value flag is a read-only chip and says why");

  // --- write, restart notice, the override list
  window.__flagCalls.length = 0;
  first.querySelector(".cdbx-switch").click();
  await sleep(60);
  ok(window.__flagCalls.join() === "1001=true", "Anthropic: flipping a flag writes it once: " + window.__flagCalls.join());
  ok(!!btn(first, "Clear") && /your override \(true\)/.test(rowState(first)), "Anthropic: the row shows the override and Clear");
  ok(idsIn(panel, "overrides") === "1001" && badge(panel, "overrides") === "1", "Anthropic: it is listed under Your overrides");
  ok(noticeText(panel, "restart").indexOf("Flag 1001") >= 0 && !restartHidden(panel), "Anthropic: the restart notice names it: " + noticeText(panel, "restart"));
  const before = window.__relaunchCalls;
  btn(panel.querySelector(".cdbx-head"), "Restart now").click();
  await sleep(40);
  ok(window.__relaunchCalls === before + 1, "Anthropic: Restart now calls appRelaunch once");
  const mine = inSect(panel, "overrides", "1001");
  mine.querySelector(".cdbx-switch").click();
  await sleep(60);
  ok(first.querySelector(".cdbx-switch").getAttribute("aria-checked") === "false" && !noticeText(panel, "restart"),
     "Anthropic: flipped back in the override list, the catalogue row follows and nothing is pending");
  await keepsFocus("Anthropic, an override", function () { return mine.querySelector(".cdbx-switch"); }, "flagsSet");
  await keepsFocus("Anthropic, the catalogue", function () { return first.querySelector(".cdbx-switch"); }, "flagsSet");
  for (const [how, answer] of [["refused", function () { return Promise.resolve({ ok: false, error: "no" }); }], ["broken", function () { return Promise.reject(new Error("gone")); }]]) {
    const set = window.cdbExtra.flagsSet, sw = first.querySelector(".cdbx-switch"), was = sw.getAttribute("aria-checked");
    window.cdbExtra.flagsSet = answer;
    sw.click();
    await sleep(40);
    window.cdbExtra.flagsSet = set;
    ok(!sw.hasAttribute("aria-busy") && !sw.disabled && sw.getAttribute("aria-checked") === was, "Anthropic: a " + how + " write leaves the switch as it was, not busy");
  }
  btn(mine, "Clear").click();
  await sleep(60);
  ok(idsIn(panel, "overrides") === "" && badge(panel, "overrides") === "0" && !btn(first, "Clear"), "Anthropic: Clear removes it from the list");

  // --- search, over ids and notes
  await type("imagine");
  ok(shownRows(panel).join() === "1002" && sect(panel, "values").hidden, "Anthropic: search matches a note: " + shownRows(panel).join());
  await type("1003");
  ok(shownRows(panel).join() === "1003", "Anthropic: and an id: " + shownRows(panel).join());
  await type("no such flag");
  ok(!shownRows(panel).length && panel.querySelector(".cdbx-nohit").textContent === 'Nothing on this page matches "no such flag".', "Anthropic: the empty state");
  await type("");
  ok(!sect(panel, "switches").hidden && badge(panel, "switches") === "2", "Anthropic: cleared, the sections are back");

  // --- reset
  fakeReset({ nothing: true }, { ok: true });
  btn(panel, "Reset this page").click();
  await sleep(40);
  ok(window.__resetCalls.join() === "preview:flags", "Anthropic: Reset this page is the flags reset: " + window.__resetCalls.join());

  // --- stored states: locked, forced, warned, dropped, value, store not loaded
  const real = { flagsCatalog: window.cdbExtra.flagsCatalog, flagsRead: window.cdbExtra.flagsRead };
  const catalog = [
    { id: "2461748452", note: "Computer Use in the Code tab (new in v1.0.0)", valueFlag: false, warn: "" },
    { id: "3834698282", note: "Quick write on Wayland", valueFlag: false, warn: "" },
    { id: "555", note: "DO NOT ENABLE: breaks the app", valueFlag: false, warn: "DO NOT ENABLE: breaks the app" },
    { id: "666", note: "Code: a long note that goes on and on about one thing; then about a second thing which only Details should carry (new in v2.0.0)", valueFlag: false, warn: "" }
  ];
  window.cdbExtra.flagsCatalog = stub({ ok: true, count: 4, entries: catalog });
  window.cdbExtra.flagsRead = stub({ ok: true, storeSeen: false, server: {}, effective: {}, overridesJson: { "999": true }, overridesJsonc: { "666": true }, builtins: { "777": true }, paths: {} });
  panel = await reopen();
  ok(/shows?|saved overrides only/.test(noticeText(panel, "store")), "Anthropic: store not loaded is said: " + noticeText(panel, "store"));
  ok(idsIn(panel, "overrides") === "666,999" && badge(panel, "overrides") === "2", "Anthropic: stored overrides, also of a flag the catalogue dropped: " + idsIn(panel, "overrides"));
  const locked = inSect(panel, "overrides", "666");
  ok(locked.querySelector(".cdbx-switch").disabled && /Set in your overrides file/.test(locked.textContent) && !btn(locked, "Clear"), "Anthropic: a .jsonc flag is locked, without Clear");
  ok(locked.querySelector(".cdbx-one").textContent.replace("Details", "") === "Code: a long note that goes on and on about one thing." &&
     /second thing which only Details should carry \(new in v2\.0\.0\)/.test(locked.querySelector(".cdbx-foldbody").textContent), "Anthropic: first clause as the sentence, the whole note in Details");
  const dropped = inSect(panel, "overrides", "999");
  ok(!dropped.querySelector(".cdbx-switch") && !btn(dropped, "Clear") && /Not in this build's flag list/.test(dropped.textContent), "Anthropic: a dropped flag says so and offers no switch");
  await openSect(panel, "switches");
  const warned = inSect(panel, "switches", "555");
  ok(warned.querySelector(".cdbx-switch").disabled && /DO NOT ENABLE - locked/.test(warned.querySelector(".cdbx-caution").textContent), "Anthropic: a warned flag keeps its warning visible and is locked");
  ok(/forced on by claude-desktop-extra/.test(rowState(inSect(panel, "switches", "777"))), "Anthropic: a built-in force outside the catalogue has a row");
  const tag = (id) => { const t = inSect(panel, "switches", id).querySelector(".cdbx-tag"); return t ? t.textContent : ""; };
  ok(tag("2461748452") === "Computer Use" && tag("3834698282") === "Quick write" && tag("555") === "", "Anthropic: flags of other pages carry that page's name");
  textBudget(panel, "Anthropic, stored states", null);

  // --- the real catalogue: chunks, search, the sentence rule
  for (const s of ["switches", "values"]) if (sect(panel, s).open) await openSectOff(panel, s);
  const big = window.__realCatalog;
  ok(Array.isArray(big) && big.length > 1500, "Anthropic: the real catalogue is loaded in the fixture: " + (big && big.length));
  window.cdbExtra.flagsCatalog = stub({ ok: true, count: big.length, entries: big });
  window.cdbExtra.flagsRead = stub({ ok: true, storeSeen: true, server: {}, effective: {}, overridesJson: {}, overridesJsonc: {}, builtins: {}, paths: {} });
  panel = await reopen();
  const values = big.filter(function (e) { return e.valueFlag; }).length;
  ok(badge(panel, "switches") === String(big.length - values) && badge(panel, "values") === String(values), "Anthropic: real counts: " + badge(panel, "switches") + " + " + badge(panel, "values"));
  textBudget(panel, "Anthropic, real catalogue, default view", 80, ".cdbx-notices");
  ok(panel.querySelectorAll(".cdbx-row").length === 0, "Anthropic: nothing drawn while closed");
  await openSect(panel, "switches");
  const n = () => sect(panel, "switches").querySelectorAll(".cdbx-row").length;
  ok(n() === 60, "Anthropic: opening draws 60 rows: " + n());
  textBudget(panel, "Anthropic, first chunk", null);
  const moreBtn = () => Array.from(sect(panel, "switches").querySelectorAll("button")).find(function (b) { return /^Show more/.test(b.textContent); });
  ok(!!moreBtn() && moreBtn().textContent === "Show more (" + (big.length - values - 60) + " left)", "Anthropic: and offers the rest");
  moreBtn().focus();
  moreBtn().click();
  await sleep(40);
  ok(n() === 120 && document.activeElement === moreBtn(), "Anthropic: Show more adds 60 and keeps the focus: " + n());
  await type("code");
  ok(n() === 25, "Anthropic: a search draws 25 per section: " + n());
  ok(/^\d+ of \d+$/.test(badge(panel, "switches")), "Anthropic: and counts all hits: " + badge(panel, "switches"));
  moreBtn().click();
  await sleep(40);
  ok(n() === 50, "Anthropic: Show more in a search adds 25: " + n());
  await type("zz no such flag");
  ok(!shownRows(panel).length, "Anthropic: nothing");
  await type("");
  ok(!sect(panel, "switches").hidden && sect(panel, "switches").open, "Anthropic: the section the user opened is open again after the search");

  // --- a failed read
  window.cdbExtra.flagsRead = stub({ ok: false, error: "Linux only" });
  panel = await reopen();
  ok(/Flag state is unavailable: Linux only/.test(panel.textContent) && !!btn(panel, "Reset all Extra settings"), "Anthropic: a failed read says so, the footer stays");
  window.cdbExtra.flagsCatalog = real.flagsCatalog;
  window.cdbExtra.flagsRead = real.flagsRead;
}

// The Deployment panel: the 1P/3P switch writes the persisted deploymentMode and
// the managed-settings keys are rendered from the catalog the main process sends.
// The fixture below runs in 1P with a stored gateway config, which is exactly the
// state where the switch matters.
async function deployPanel(deployItem) {
  const reopen = async function () {
    document.getElementById("row-account").click();
    await sleep(30);
    deployItem.click();
    await sleep(140);
    return document.querySelector(".cdbx-panel");
  };
  const badge = (p, s) => sect(p, s).querySelector(".cdbx-sec-n").textContent;
  const openSect = async function (p, s) { if (!sect(p, s).open) { sect(p, s).querySelector("summary").click(); await sleep(40); } };
  const keyOf = (row) => { const d = row.querySelector(".cdbx-foldbody dd"); return d ? d.textContent : ""; };
  const rowsOf = (p, s) => Array.from(sect(p, s).querySelectorAll(".cdbx-row")).filter(function (r) { return !r.hidden; });
  const keyRow = (p, s, key) => rowsOf(p, s).find(function (r) { return keyOf(r) === key; });
  const toastText = () => document.querySelector(".cdbx-toast").textContent;
  const base = JSON.parse(JSON.stringify(window.__deployState));

  deployItem.click();
  await sleep(140);
  let panel = await frameContract("Deployment", null);
  if (!panel) return;
  ok(panel.querySelector(".cdbx-lead").textContent === "Choose between your claude.ai account (1P) and your own AI provider (3P).", "Deployment: the lead sentence");
  ok(footLines(panel).join(" | ") === "Configuration=/home/u/.config/Claude-3p/configLibrary/aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee.json | Deployment mode=/home/u/.config/Claude-3p/claude_desktop_config.json | Managed policy (absent)=/etc/claude-desktop/managed-settings.json",
     "Deployment: the three files: " + footLines(panel).join(" | "));
  ok(!btn(panel, "Reset this page") && !!btn(panel, "Reset all Extra settings") && /no "Reset this page", and "Reset all Extra settings" leaves them alone/.test(panel.querySelector(".cdbx-foot > p").textContent),
     "Deployment: no page reset, and the footer says Reset all leaves these files alone");
  ok(Array.from(panel.querySelectorAll(".cdbx-sect")).map(function (s) { return s.getAttribute("data-cdbx-section") + ":" + s.open; }).join() ===
     "mode:true,set:true,keys-connection:false,keys-sandbox:false,file:false", "Deployment: mode and Set open, the rest closed");
  ok(badge(panel, "set") === "5" && badge(panel, "keys-connection") === "5" && badge(panel, "keys-sandbox") === "2", "Deployment: counts, other providers' keys not counted: " + badge(panel, "set") + " " + badge(panel, "keys-connection"));
  ok(!sect(panel, "keys-connection").querySelector(".cdbx-row"), "Deployment: a closed group draws no row");
  textBudget(panel, "Deployment, default view", 220, ".cdbx-notices");
  keyboardContract(panel, "Deployment");
  headlineContract(panel, "Deployment page");

  // --- the mode switch
  const seg = panel.querySelectorAll(".cdbx-seg-b");
  ok(seg.length === 2 && seg[0].textContent === "1P" && seg[1].textContent === "3P", "Deployment: exactly 1P and 3P");
  ok(seg[0].getAttribute("aria-pressed") === "true" && panel.textContent.indexOf("Running now: Personal") >= 0, "Deployment: the running mode and the next one");
  ok(noticeText(panel, "restart").indexOf("Deployment mode") < 0, "Deployment: no restart notice while they agree");
  seg[1].click();
  await sleep(80);
  ok(window.__deployCalls.indexOf("mode:3p") >= 0 && seg[1].getAttribute("aria-pressed") === "true" && seg[0].getAttribute("aria-pressed") === "false", "Deployment: 3P persists and is pressed");
  ok(noticeText(panel, "restart").indexOf("Deployment mode") >= 0 && !btn(panel.querySelector(".cdbx-head"), "Restart now").hidden, "Deployment: the restart notice appears, with Restart now");
  const forget = btn(panel.querySelector(".cdbx-mode"), "Forget mode");
  ok(!!forget && !forget.hidden, "Deployment: Forget mode, shown because a choice is saved");
  forget.click();
  await sleep(60);
  ok(window.__deployCalls.indexOf("mode:clear") >= 0 && forget.hidden, "Deployment: it clears the saved key and goes");
  ok(panel.querySelector(".cdbx-mode-next").textContent.indexOf("deploymentMode") < 0, "Deployment: the next-start line stops citing a saved choice");
  seg[0].click();
  await sleep(60);
  ok(noticeText(panel, "restart").indexOf("Deployment mode") < 0, "Deployment: back to the running mode, nothing pending");

  // --- the Set list
  const gatewayKey = keyRow(panel, "set", "inferenceGatewayApiKey");
  ok(rowsOf(panel, "set").map(keyOf).join() === "inferenceProvider,inferenceModels,inferenceGatewayBaseUrl,inferenceGatewayApiKey,inferenceGatewayAuthScheme", "Deployment: the set keys first: " + rowsOf(panel, "set").map(keyOf).join());
  ok(gatewayKey.querySelector(".cdbx-one").textContent.indexOf("The key Claude sends to your gateway.") === 0 && gatewayKey.querySelector(".cdbx-title-t").textContent === "Gateway API key" &&
     gatewayKey.querySelector(".cdbx-tag").textContent === "3P", "Deployment: title, scope tag and sentence");
  const box = gatewayKey.querySelector("input");
  ok(box.type === "password" && box.value === "" && box.placeholder === "stored - type to replace", "Deployment: a credential field never holds the value");
  const area = keyRow(panel, "set", "inferenceModels").querySelector("textarea");
  ok(area.value === 'claude-opus-4-8\n{"name":"claude-sonnet-4-6","labelOverride":"Sonnet"}', "Deployment: strings bare, objects one JSON line each: " + JSON.stringify(area.value));
  ok(!!btn(keyRow(panel, "set", "inferenceModels"), "Save") && btn(keyRow(panel, "set", "inferenceModels"), "Save").disabled, "Deployment: Save, disabled until edited");
  const staleSel = keyRow(panel, "set", "inferenceGatewayAuthScheme").querySelector("select");
  ok(staleSel.value === "auto" && /auto \(not accepted by this build\)/.test(staleSel.selectedOptions[0].textContent) &&
     Array.from(staleSel.options).map(function (o) { return o.value; }).join(",") === ",bearer,x-api-key,auto", "Deployment: a stored value outside the list stays visible");

  // --- groups, the provider gate and the search
  await openSect(panel, "keys-connection");
  ok(!keyRow(panel, "keys-connection", "inferenceVertexProjectId") && !!keyRow(panel, "keys-connection", "inferenceGatewayBaseUrl"), "Deployment: the stored provider's keys, not another's");
  const check = panel.querySelector(".cdbx-check input");
  check.click();
  await sleep(40);
  ok(!!keyRow(panel, "keys-connection", "inferenceVertexProjectId") && badge(panel, "keys-connection") === "6", "Deployment: \"Show keys for every provider\" brings them");
  check.click();
  await sleep(40);
  await type("vertexproject");
  ok(shownRows(panel).join() === "GCP project ID", "Deployment: a search finds a gated key by its name: " + shownRows(panel).join());
  await type("sk-secret");
  ok(!shownRows(panel).length, "Deployment: a search never matches a stored secret");
  await type("__cdb_unchanged__");
  ok(!shownRows(panel).length, "Deployment: nor its placeholder token");
  await type("127.0.0.1");
  ok(shownRows(panel).join() === "Gateway base URL", "Deployment: a value that is not a secret is found, once: " + shownRows(panel).join());
  await type("inferenceGatewayBaseUrl");
  ok(shownRows(panel).join() === "Gateway base URL" && sect(panel, "keys-connection").hidden, "Deployment: a key that is set shows under Set only, not again in its group: " + shownRows(panel).join());
  await type("");
  ok(panel.textContent.indexOf("sk-secret") < 0, "Deployment: the secret never reaches the page");

  // --- a boolean writes through, in both places
  await openSect(panel, "keys-sandbox");
  const chat = keyRow(panel, "keys-sandbox", "chatTabEnabled");
  const sw = chat.querySelector(".cdbx-switch");
  ok(sw.getAttribute("aria-checked") === "false" && /not set - Claude Desktop default: false/.test(rowState(chat)), "Deployment: an unset boolean says so, with the default");
  sw.click();
  await sleep(60);
  ok(window.__deployCalls.indexOf("set:chatTabEnabled=true") >= 0 && sw.getAttribute("aria-checked") === "true" && !!btn(chat, "Clear"), "Deployment: written, and Clear appears");
  ok(badge(panel, "set") === "6" && !!keyRow(panel, "set", "chatTabEnabled"), "Deployment: and it joins the Set list");
  btn(keyRow(panel, "set", "chatTabEnabled"), "Clear").click();
  await sleep(60);
  ok(window.__deployCalls.indexOf("set:chatTabEnabled=null") >= 0 && badge(panel, "set") === "5" && sw.getAttribute("aria-checked") === "false", "Deployment: Clear removes it in both places");
  const locked = keyRow(panel, "keys-sandbox", "disableDeploymentModeChooser");
  ok(locked.querySelector(".cdbx-switch").disabled && rowState(locked) === "read-only" && /Read-only: it overrides the switch above\./.test(locked.textContent), "Deployment: a locked key is read-only and says why");

  // --- Clear all, two clicks
  const clearAll = btn(panel, "Clear all");
  ok(!!clearAll && !clearAll.hidden, "Deployment: Clear all, shown because keys are set");
  clearAll.click();
  await sleep(40);
  ok(window.__deployCalls.indexOf("clear") < 0 && /^Click again to clear 5 keys$/.test(clearAll.textContent) && clearAll.classList.contains("cdbx-armed") && sect(panel, "set").open, "Deployment: one click only arms: " + clearAll.textContent);
  clearAll.click();
  await sleep(60);
  ok(window.__deployCalls.indexOf("clear") >= 0, "Deployment: the second click clears");

  // --- the dropdown popup is opaque
  panel = document.querySelector(".cdbx-panel");
  const sel = panel.querySelector(".cdbx-select");
  const opt = sel.querySelector("option");
  ok(alphaOf(getComputedStyle(sel).backgroundColor) === 1 && alphaOf(getComputedStyle(opt).backgroundColor) === 1 && getComputedStyle(opt).backgroundColor !== getComputedStyle(opt).color, "Deployment: the select and its options are opaque and readable");
  ok(panel.style.getPropertyValue("--cdbx-surface") === "rgb(38,38,36)" && panel.style.getPropertyValue("--cdbx-ink") === "rgb(245, 244, 239)" && !!panel.style.colorScheme, "Deployment: the modal's surface and ink were measured");

  // --- the footer opens by location name
  const links = Array.from(panel.querySelectorAll(".cdbx-file"));
  btn(links[0], "Open").click();
  btn(links[1], "Folder").click();
  btn(links[2], "Folder").click();
  await sleep(40);
  ok(["deploy-config:open", "deploy-mode:folder", "managed:folder"].every(function (c) { return window.__revealCalls.indexOf(c) >= 0; }), "Deployment: Open and Folder send a location name: " + window.__revealCalls.slice(-3).join());

  // --- the Ollama line under "Gateway base URL" (issue #377)
  const gwRow = () => keyRow(document.querySelector(".cdbx-panel"), "set", "inferenceGatewayBaseUrl");
  const ollamaLine = () => { const r = gwRow(); return r ? r.querySelector(".cdbx-deploy-ollama") : null; };
  const lineText = (l) => l && l.firstChild ? l.firstChild.nodeValue : "";
  ok((window.__deployOllamaCalls || []).length >= 1 && window.__deployOllamaCalls.every(function (n) { return n === 0; }),
     "Deployment: main is asked for the Ollama line with no argument: " + JSON.stringify(window.__deployOllamaCalls));
  ok(!!gwRow() && !ollamaLine(), "Deployment: not Ollama: nothing under the row");
  const HEAD = "Ollama 0.40.22 answers at this address.";
  const TOO_SMALL = " A context below 32,000 tokens is too small for this app: a Chat request is about 15,000 tokens with Desktop home \"no-vm\" and about 32,000 with the default home, " +
    "a Code session about 30,000. Ollama refuses longer prompts (\"the prompt is longer than the context length\") or cuts them, and the answers stop " +
    "making sense. Raise the context in Ollama: start it with OLLAMA_CONTEXT_LENGTH=64000, or use a model copy made with \"PARAMETER num_ctx\" and put " +
    "its name in the Model list (Ollama recipe, step 2).";
  const dv = [
    [{ version: "0.40.22", models: [] }, HEAD + " No model is loaded right now: send a first message, then use \"Check again\" to see the context it runs with.", false, "Ollama, nothing loaded"],
    [{ version: "0.40.22", models: [{ name: "llama3.1-48k:latest", context: 49152, gpuPercent: 100 }] },
      HEAD + " Loaded now: llama3.1-48k with a context of 49,152 tokens.", false, "one model, enough context, :latest stripped"],
    [{ version: "0.40.22", models: [{ name: "llama3.1-48k:latest", context: 49152, gpuPercent: 100 }, { name: "qwen2.5:7b", context: 32768, gpuPercent: 80 }] },
      HEAD + " Loaded now: llama3.1-48k (49,152), qwen2.5:7b (32,768). 20% of qwen2.5:7b runs on the CPU, which slows every turn.", false, "several models"],
    [{ version: "0.40.22", models: [{ name: "llama3.1:latest", context: 4096, gpuPercent: 60 }] },
      HEAD + " Loaded now: llama3.1 with a context of 4,096 tokens." + TOO_SMALL + " 40% of the model runs on the CPU, which slows every turn.", true, "a context below 32,000"],
    [{ version: "0.40.22", models: [{ name: "a:latest", context: 65536, gpuPercent: null }, { name: "b:9b", context: 8192, gpuPercent: null }] },
      HEAD + " Loaded now: a (65,536), b:9b (8,192)." + TOO_SMALL, true, "any one model below 32,000"]
  ];
  for (const [o, want, warn, label] of dv) {
    window.__deployOllama = o;
    await reopen();
    const l = ollamaLine();
    ok(!!l && lineText(l) === want && l.classList.contains("cdbx-warn") === warn, "Deployment: " + label + ": " + lineText(l));
  }
  const again = ollamaLine() && btn(ollamaLine(), "Check again");
  ok(!!again, "Deployment: the line carries a Check again button");
  const before = window.__deployOllamaCalls.length;
  window.__deployOllama = { version: "0.40.22", models: [] };
  again.click(); await sleep(60);
  ok(window.__deployOllamaCalls.length === before + 1 && /No model is loaded/.test(lineText(ollamaLine())), "Deployment: Check again asks once more");
  await type("gateway base");
  ok(window.__deployOllamaCalls.length === before + 1 && Array.from(document.querySelectorAll(".cdbx-deploy-ollama")).length >= 1, "Deployment: a search draws rows from the kept answer, without asking again");
  await type("");
  window.__deployOllama = null;
  btn(ollamaLine(), "Check again").click(); await sleep(60);
  ok(!ollamaLine(), "Deployment: Ollama gone: the line disappears");
  window.__deployOllama = { version: "0.40.22", models: [{ name: "llama3.1:latest", context: 4096, gpuPercent: 100 }] };
  await reopen();
  ok(!!ollamaLine(), "Deployment: a line is painted before the save");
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
  ok(window.__deployCalls.indexOf('set:inferenceGatewayBaseUrl="http://127.0.0.1:11435"') >= 0 && !!release && !ollamaLine(), "Deployment: saving the base URL drops the old line at once");
  if (release) release();
  await sleep(40);
  ok(!!ollamaLine() && /No model is loaded/.test(lineText(ollamaLine())), "Deployment: and the new answer is painted");
  window.cdbExtra.deployOllama = realOllama;
  window.__deployOllama = { version: "0.40.22", models: [] };
  window.__deployState.local.values = Object.assign(JSON.parse(JSON.stringify(base.local.values)), { inferenceProvider: "vertex" });
  const n0 = window.__deployOllamaCalls.length;
  await reopen();
  ok(window.__deployOllamaCalls.length === n0 && !document.querySelector(".cdbx-deploy-ollama"), "Deployment: a provider other than gateway: no call, no line");
  window.__deployOllama = null;

  // --- the first provider moves the row to the set keys
  delete window.__deployState.local.values.inferenceProvider;
  await reopen();
  await openSect(document.querySelector(".cdbx-panel"), "keys-connection");
  const provider = keyRow(document.querySelector(".cdbx-panel"), "keys-connection", "inferenceProvider").querySelector("select");
  provider.focus();
  provider.value = "gateway";
  provider.dispatchEvent(new Event("change", { bubbles: true }));
  await sleep(80);
  ok(!provider.isConnected && document.activeElement === keyRow(document.querySelector(".cdbx-panel"), "set", "inferenceProvider").querySelector("select"),
     "Deployment: the focus follows the provider to its row under Set");

  // --- the raw file, invalid JSON included
  window.__deployState = JSON.parse(JSON.stringify(base));
  panel = await reopen();
  await openSect(panel, "file");
  btn(panel, "Show the configuration file").click();
  await sleep(60);
  const raw = sect(panel, "file").querySelector("textarea");
  ok(!!raw && /stored secrets show as "__cdb_unchanged__"/.test(sect(panel, "file").textContent), "Deployment: the file is shown, with the secret rule");
  const realSave = window.cdbExtra.deploySaveRaw;
  window.cdbExtra.deploySaveRaw = stub({ ok: false, error: "invalid JSON (x)" });
  raw.value = "{ broken";
  btn(panel, "Save the file").click();
  await sleep(60);
  ok(toastText() === "Not saved: invalid JSON (x)" && raw.value === "{ broken" && !btn(panel, "Save the file").disabled, "Deployment: invalid JSON is refused, the text stays: " + toastText());
  window.cdbExtra.deploySaveRaw = realSave;

  // --- managed by policy
  window.__deployState = Object.assign(JSON.parse(JSON.stringify(base)), { editable: false, source: "managed", locksSignIn: true,
    managed: { present: true, usable: true, keys: ["inferenceProvider"], provider: "gateway", locksSignIn: true, policyMode: "3p", error: "" } });
  panel = await reopen();
  ok(/A managed policy file is active/.test(noticeText(panel, "managed")) && /cannot be switched to 1P/.test(noticeText(panel, "managed")), "Deployment: managed: said as a notice");
  ok(btn(panel, "Clear all").hidden && btn(panel.querySelector(".cdbx-mode"), "Forget mode").hidden, "Deployment: managed: no Clear all, no Forget mode");
  const ro = keyRow(panel, "set", "inferenceGatewayBaseUrl");
  ok(ro.querySelector("input").disabled && !btn(ro, "Clear") && /read-only while the managed policy file is active/.test(rowState(ro)), "Deployment: managed: keys are read-only");
  ok(!btn(keyRow(panel, "set", "inferenceModels"), "Save"), "Deployment: managed: no Save");

  window.__deployState = Object.assign(JSON.parse(JSON.stringify(base)), { managed: { present: true, usable: false, keys: [], error: "ignored: bad owner" } });
  panel = await reopen();
  ok(/being ignored/.test(noticeText(panel, "managed")) && /ignored: bad owner/.test(noticeText(panel, "managed")), "Deployment: an ignored policy file is said");

  // --- nothing stored yet, 3P running, several configurations, unknown keys
  window.__deployState = Object.assign(JSON.parse(JSON.stringify(base)), { source: "none", persisted: null,
    local: { present: false, appliedId: "", entries: [], file: "", values: {}, unknown: [] } });
  panel = await reopen();
  ok(badge(panel, "set") === "0" && /Nothing is set\./.test(sect(panel, "set").textContent) && btn(panel, "Clear all").hidden && !rowOf(panel, "Active configuration"), "Deployment: nothing configured");
  ok(footLines(panel)[0] === "Configuration=/home/u/.config/Claude-3p/configLibrary", "Deployment: nothing configured: the footer names the folder");

  const two = JSON.parse(JSON.stringify(base));
  two.running = "3p"; two.expected = "3p"; two.persisted = "3p";
  two.local.entries.push({ id: "bbbbbbbb-bbbb-4ccc-8ddd-eeeeeeeeeeee", name: "Work" });
  two.local.unknown = ["oldKey"];
  window.__deployState = two;
  panel = await reopen();
  ok(panel.textContent.indexOf("Running now: Third-party inference") >= 0 && noticeText(panel, "restart").indexOf("Deployment mode") < 0, "Deployment: 3P running");
  ok(/oldKey/.test(noticeText(panel, "unknown")), "Deployment: keys the build does not know are named");
  const pick = rowOf(panel, "Active configuration").querySelector("select");
  ok(pick.options.length === 3 && pick.value === two.local.appliedId, "Deployment: several configurations, the applied one chosen");
  pick.value = "bbbbbbbb-bbbb-4ccc-8ddd-eeeeeeeeeeee";
  pick.dispatchEvent(new Event("change", { bubbles: true }));
  await sleep(140);
  ok(window.__deployCalls.indexOf("apply:bbbbbbbb-bbbb-4ccc-8ddd-eeeeeeeeeeee") >= 0, "Deployment: choosing one applies it");

  // --- old main / preload
  const realRead = window.cdbExtra.deployRead;
  delete window.cdbExtra.deployRead;
  panel = await reopen();
  ok(/does not expose the deployment bridge/.test(panel.textContent) && !!btn(panel, "Reset all Extra settings"), "Deployment: an old preload says so");
  window.cdbExtra.deployRead = stub({ ok: false, error: "nope" });
  panel = await reopen();
  ok(/configuration is unavailable: nope/.test(panel.textContent), "Deployment: a failed read says so");
  window.cdbExtra.deployRead = realRead;
  window.__deployState = base;
}

async function themesPanel(themesItem) {
  function cards() { return Array.from(document.querySelectorAll(".cdbx-panel .cdbx-card")); }
  function cardOf(name) { return cards().find(function (c) { return c.querySelector(".cdbx-cardname").textContent === name; }); }
  function activeCards() { return cards().filter(function (c) { return c.classList.contains("cdbx-on") && c.getAttribute("aria-pressed") === "true"; }).map(function (c) { return c.querySelector(".cdbx-cardname").textContent + ":" + c.querySelector(".cdbx-badge").textContent; }).join(","); }
  function shownCards() { return cards().filter(function (c) { return c.getClientRects().length > 0; }).map(function (c) { return c.querySelector(".cdbx-cardname").textContent; }).join(","); }
  async function reopen() {
    document.getElementById("row-account").click();
    await sleep(30);
    themesItem.click();
    await sleep(80);
    return document.querySelector(".cdbx-panel");
  }
  function choose(title, value) {
    const s = rowOf(document.querySelector(".cdbx-panel"), title).querySelector("select");
    s.value = value;
    s.dispatchEvent(new Event("change", { bubbles: true }));
    return sleep(80);
  }
  function toastText() { return document.querySelector(".cdbx-toast").textContent; }
  const FULL = "Stock:1 | Your themes:1 | Linux:1 | Gaming:3 | Common:5 | More:1";
  let panel = await reopen();
  await frameContract("Themes", ["Saved by this page=claude-desktop-extra.json", "Your own overrides=claude-desktop-extra.jsonc", "Your own themes=themes.d"]);
  ok(!!sect(panel, "looks") && !!sect(panel, "stock"), "the Themes panel renders sections");
  if (!sect(panel, "looks")) return;
  keyboardContract(panel, "Themes");
  textBudget(panel, "Themes", 170, ".cdbx-cardname");
  ok(shownRows(panel).join("|") === "Animated backdrop|Overlay|Frosted message input|Frost only the input field",
     "the four appearance rows share one section, in order: " + shownRows(panel).join("|"));
  ok(!panel.querySelector(".cdbx-row .cdbx-note, .cdbx-row .cdbx-id, .cdbx-row .cdbx-state"), "no row has the old note, title or state line");
  for (const title of ["Frosted message input", "Frost only the input field"]) {
    const row = rowOf(panel, title), sw = row.querySelector('.cdbx-switch[aria-label="' + title + '"]');
    ok(!!sw && !sw.disabled && rowState(row) === "Off", title + ": a switch, off: " + rowState(row));
    sw.click(); await sleep(20);
    ok(sw.getAttribute("aria-checked") === "true" && rowState(row) === "On", title + ": toggles live, the state follows: " + rowState(row));
    sw.click(); await sleep(20);
    ok(sw.getAttribute("aria-checked") === "false" && rowState(row) === "Off", title + ": and back");
  }
  {
    const origComposerRead = window.cdbExtra.transparentChatComposerRead;
    const origFieldRead = window.cdbExtra.frostedReplyFieldRead;
    window.cdbExtra.transparentChatComposerRead = window.cdbExtra.frostedReplyFieldRead = function () {
      return Promise.resolve({ ok: false, error: "message input appearance is Linux only" });
    };
    panel = await reopen();
    ok(shownRows(panel).join("|") === "Animated backdrop|Overlay" && sect(panel, "looks").querySelector(".cdbx-sec-n").textContent === "2",
       "'Linux only' rows are gone and not counted: " + shownRows(panel).join("|"));
    const list = window.__scenes, over = window.__overlays, cur = window.__overlay;
    window.__scenes = []; window.__overlays = []; window.__overlay = null;
    panel = await reopen();
    ok(sect(panel, "looks").hidden, "with nothing to choose in any row the whole section is hidden");
    window.__scenes = list; window.__overlays = over; window.__overlay = cur;
    window.cdbExtra.transparentChatComposerRead = origComposerRead;
    window.cdbExtra.frostedReplyFieldRead = origFieldRead;
    panel = await reopen();
  }
  ok(!panel.querySelector('.cdbx-switch[aria-label="open files with Ctrl+P from a quick-open box over the Files panel"]'),
     "the Files quick open switch is NOT in the Themes panel");

  headlineContract(panel, "Themes gallery");
  {
    const h = sect(panel, "stock").querySelector(".cdbx-sec-h");
    h.querySelector(".cdbx-sec-t").dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true }));
    ok(h.classList.contains("cdbx-sheen-play"), "a click on a headline label adds cdbx-sheen-play");
    h.dispatchEvent(new window.Event("animationend"));
    ok(!h.classList.contains("cdbx-sheen-play"), "animationend removes it again");
    if (!sect(panel, "stock").open) h.click();
  }
  const secs = sections();
  ok(labels() === FULL, "section order and counts: " + labels());
  ok(secs[2].cards.join(",") === "Cachyos", "Linux category sits right after Your themes");
  ok(secs[3].cards.join(",") === "Mario,My-neon,Zelda", "Gaming is alphabetical, whatever the source: " + secs[3].cards.join(","));
  ok(secs[1].cards.join(",") === "My-own", "Your themes holds the non-gaming custom theme only");
  // Built-in and community share one section: the packaging tier is not
  // something a user picks a theme by.
  ok(secs[4].cards.join(",") === "Almond,Catppuccin-mocha,Dracula,Nord,Solarized",
     "Common merges built-in and community, alphabetically, and keeps the entry with no category field: " + secs[4].cards.join(","));
  ok(secs[5].cards.join(",") === "Mystery", "an unknown source tier is still shown, under More");
  ok(cards().length === 12, "every theme appears exactly once across the sections (" + cards().length + ")");
  ok(activeCards() === "Mario:Active + overlay", "the active card is marked, with the overlay merged over it: " + activeCards());

  // Search: across sections, empty headings go, no redraw.
  const mario = cardOf("Mario");
  await type("nord");
  ok(labels() === "Common:1 of 5" && shownCards() === "Nord", "one theme leaves one section: " + labels());
  await type("linux");
  ok(shownCards() === "Cachyos", "the search also matches the linux category: " + shownCards());
  await type("gaming");
  ok(shownCards() === "Mario,My-neon,Zelda", "and the gaming category: " + shownCards());
  for (const q of ["claude", "default", "stock", "none", "original", "reset"]) {
    await type(q);
    ok(shownCards().split(",").indexOf("Claude default") >= 0, "'" + q + "' finds the Claude default card: " + shownCards());
  }
  await type("zzzz");
  ok(labels() === "" && /matches "zzzz"/.test(panel.querySelector(".cdbx-nohit").textContent) && !panel.querySelector(".cdbx-nohit").hidden,
     "nothing matches: no heading, and it says so");
  await type("");
  ok(labels() === FULL && cardOf("Mario") === mario && panel.querySelector(".cdbx-nohit").hidden, "clearing it brings every section back, the cards were never redrawn");

  // The footer names the file a pick is really saved to, and follows the engine's answer.
  const seen = window.__revealCalls.length;
  btn(panel.querySelector(".cdbx-foot"), "Open").click();
  await sleep(40);
  btn(panel.querySelector(".cdbx-foot"), "Folder").click();
  await sleep(40);
  Array.from(panel.querySelectorAll(".cdbx-pathbtn")).pop().click();
  await sleep(40);
  ok(window.__revealCalls.slice(seen).join(",") === "config-json:open,config-json:folder,themes-dir:open", "Open and Folder send a location name: " + window.__revealCalls.slice(seen).join(","));
  cardOf("Zelda").focus();
  cardOf("Zelda").click();
  await sleep(60);
  ok(window.__applyCalls.join(",") === "zelda" && activeCards() === "Zelda:Active + overlay", "a click applies and moves the mark: " + activeCards());
  ok(document.activeElement === cardOf("Zelda"), "and leaves the focus on the card");
  ok(footLines(panel).join(" | ") === "Saved by this page=claude-desktop-extra.jsonc | Your own themes=themes.d",
     "saved to the overrides file: one line for that file, not two: " + footLines(panel).join(" | "));
  ok(/same file/.test(panel.querySelector(".cdbx-foot > p").textContent) && /claude-desktop-extra\.json\./.test(panel.querySelector(".cdbx-foot > p").textContent),
     "and it says where the switches go: " + panel.querySelector(".cdbx-foot > p").textContent);
  panel = await reopen();

  // The backdrop: a select that applies at once.
  let row = rowOf(panel, "Animated backdrop"), select = row.querySelector("select");
  ok(select.value === "" && Array.from(select.querySelectorAll("optgroup")).map(function (g) { return g.label + ":" + g.children.length; }).join("|") === "Linux scenes:1|Animated scenes:1|Gaming scenes:1",
     "the scenes are grouped");
  await choose("Animated backdrop", "honu");
  row = rowOf(panel, "Animated backdrop");
  ok(window.__backdropCalls.join(",") === "honu" && row.querySelector("select").value === "honu", "choosing a scene saves it: " + window.__backdropCalls.join(","));
  ok(/^Backdrop Honu Lagoon - saved to /.test(toastText()), "and says so: " + toastText());
  ok(/turtles/.test(row.querySelector(".cdbx-foldbody").textContent), "the scene's own text is in Details");

  // The overlay: the engine's candidates, None turns it off.
  select = rowOf(panel, "Overlay").querySelector("select");
  ok(select.value === "wallpaper-accent" && Array.from(select.options).map(function (o) { return o.value + "=" + o.textContent; }).join("|") ===
     "=None|wallpaper-accent=Wallpaper accent|my-own=My-own|my-neon=My-neon", "None first, then the candidates in engine order, the active one chosen");
  await choose("Overlay", "");
  ok(window.__overlayCalls.length === 1 && window.__overlayCalls[0] === "" && activeCards() === "Mario:Active", "None turns it off and the badge drops the note: " + activeCards());
  window.__overlayFail = true;
  await choose("Overlay", "my-own");
  select = rowOf(panel, "Overlay").querySelector("select");
  ok(select.value === "" && !select.disabled && /Could not change the overlay: disk full/.test(toastText()), "a refused write puts the select back and says why");
  window.__overlayFail = false;

  // Claude default: applies "", and what stays on is named under it.
  const still = function () { const n = panel.querySelector(".cdbx-still"); return n && !n.hidden ? n.textContent : ""; };
  ok(still() === "", "no hint while a theme is active");
  rowOf(panel, "Frosted message input").querySelector(".cdbx-switch").click();
  await sleep(30);
  window.__applyCalls = [];
  cardOf("Claude default").click();
  await sleep(80);
  ok(window.__applyCalls.length === 1 && window.__applyCalls[0] === "" && activeCards() === "Claude default:Active", "the card applies \"\" and is the active one: " + activeCards());
  ok(window.__backdropCalls.length === 1 && window.__overlayCalls.length === 2, "it changes the theme only");
  ok(/^Still on: Animated backdrop, Frosted message input\. "Reset this page"/.test(still()), "one line names what is still on: " + still());
  rowOf(panel, "Frosted message input").querySelector(".cdbx-switch").click();
  await sleep(30);
  await choose("Animated backdrop", "off");
  ok(still() === "", "and goes when nothing is: " + still());
  // An overlay needs a theme: the choice is kept and not called on.
  window.__overlayIdle = true;
  await choose("Overlay", "my-own");
  ok(rowOf(panel, "Overlay").querySelector("select").value === "my-own" && /waits for a theme/.test(toastText()), "an overlay chosen with Claude default stays chosen and says it waits: " + toastText());
  window.__overlayIdle = false;
  window.__themesActive = null;
  panel = await reopen();
  ok(activeCards() === "Claude default:Active", "no theme set: Claude default is active when the page opens");
  window.__themesActive = "mario";
  window.__backdrop = "";

  document.getElementById("row-account").click();
  await sleep(20);
  window.__cdbExtraOpen("themes", "stock");
  await sleep(100);
  panel = document.querySelector(".cdbx-panel");
  ok(document.activeElement === sect(panel, "stock").querySelector("summary"), "a deep link opens Themes at Stock, focus on its heading");

  // The engine is missing: no dead card.
  const orig = window.cdbExtra.themesList;
  window.cdbExtra.themesList = function () { return Promise.resolve({ ok: false, error: "no engine" }); };
  panel = await reopen();
  ok(panel.querySelector(".cdbx-error").textContent === "Themes are unavailable: no engine" && !cards().length, "without the engine: the reason, no cards");
  window.cdbExtra.themesList = orig;

  // Reset, once through the page: fresh state afterwards.
  panel = await reopen();
  fakeReset({}, function () { window.__themesActive = null; return { ok: true, results: [{ label: "Theme", state: "done" }], backupDir: "/home/u/b" }; });
  btn(panel, "Reset this page").click();
  await sleep(100);
  ok(window.__resetCalls.join(",") === "preview:themes,apply:themes:t1", "Reset this page asks main for this page only: " + window.__resetCalls.join(","));
  ok(noticeText(panel, "reset").indexOf("Reset. A copy of your old settings is in /home/u/b.") === 0 && activeCards() === "Claude default:Active", "the result is shown and the page read again: " + noticeText(panel, "reset"));
  window.__themesActive = "mario";
}

// The frame itself, on a test page built from its own functions (the "frame"
// scenario hands them out as window.__kit; a page without the frame has none).
async function framePanel(themesItem) {
  const kit = window.__kit || {};
  ok(typeof kit.framePage === "function", "the page has the frame");
  if (typeof kit.framePage !== "function") return;
  const calls = [], kept = {}, matchCalls = [];
  const saved = { a: false, r: false, l: true };
  let footer = {}, page = null;
  function spec(key, more) {
    window.cdbExtra["t" + key + "Read"] = function () { return Promise.resolve(Object.assign({ ok: true, enabled: saved[key] }, more.answer)); };
    window.cdbExtra["t" + key + "Set"] = function (on) { calls.push(key + "=" + on); if (window.__tFail) return Promise.resolve({ ok: false, error: "disk full" }); saved[key] = on; return Promise.resolve({ ok: true }); };
    return Object.assign({ read: "t" + key + "Read", write: "t" + key + "Set", isOn: function (r) { return r.enabled === true; }, writeArg: function (n) { return n; },
      toast: function (n) { return n ? "yes" : "no"; }, errorPrefix: "Could not: " }, more);
  }
  window.__testPage = function (panel, target) {
    page = kit.framePage(panel, { kind: "themes", lead: "One sentence.", about: ["About text."], target: target });
    page.action("Re-check", function () { calls.push("recheck"); }, "Run again");
    const one = page.section({ id: "one", title: "First" });
    kept.a = one.toggle(spec("a", { title: "Alpha", sentence: "Does alpha.", caution: "Mind the gap.", keywords: "hiddenword", details: ["Folded zebra text."], state: function (on) { return on ? "ready" : ""; } }));
    kept.r = one.toggle(spec("r", { title: "Beta", sentence: "Does beta.", restartOwed: function (on) { return on !== false; } }));
    kept.l = one.toggle(spec("l", { title: "Gamma", sentence: "Does gamma.", details: ["More."], answer: { lockedByJsonc: true } }));
    one.sub("Group");
    kept.s = one.row({ title: "Delta", sentence: "Status row.", pill: ["ok", "OK"], tags: ["3P mode only"], details: [{ h: "Head" }, { cmd: "echo zebra" }, { li: ["x"] }, { dl: [["k", "v"]], mono: true }, { href: "https://example.com", text: "web" }, { button: "Do it", run: function () { calls.push("block"); } }] });
    const two = page.section({ id: "two", title: "Second", open: false, action: kit.confirmButton("Clear", "Click again to clear", function () { calls.push("clear"); }) });
    kept.e = two.row({ title: "Epsilon", sentence: "Has an editor." });
    kept.ed = kept.e.editor({ label: "Text", value: "old", save: "Save", onSave: function (v, done) { calls.push("save:" + v); setTimeout(done, 10); } });
    const three = page.section({ id: "three", title: "Third" });
    three.total = 9;
    three.match = function (words, inAll) { matchCalls.push(words.join("+")); return words.length && inAll("quokka") ? 1 : 0; };
    page.footer(footer);
  };
  async function open(target) {
    document.getElementById("row-account").click();
    await sleep(20);
    themesItem.click();
    await sleep(60);
    if (target) { page.goTo(target); await sleep(30); }
    return document.querySelector(".cdbx-panel");
  }
  let panel = await open();
  ok(btn(panel, "Restart now").hidden && noticeText(panel, "restart") === "", "nothing owed: no restart notice, no button");
  await frameContract("Themes", ["Saved by this page=claude-desktop-extra.json", "Your own overrides=claude-desktop-extra.jsonc"]);
  ok(/A value in your own overrides wins and locks the control/.test(panel.querySelector(".cdbx-foot").textContent), "the footer says what the overrides file does");
  keyboardContract(panel, "frame");
  textBudget(panel, "frame", 100);
  const head = panel.querySelector(".cdbx-head"), scroll = panel.querySelector(".cdbx-scroll");
  scroll.scrollTop = 200;
  ok(scroll.scrollTop > 0 && head.getBoundingClientRect().top >= panel.getBoundingClientRect().top && panel.scrollHeight === panel.clientHeight, "the page scrolls under a header that stays");
  btn(panel, "Re-check").click();
  ok(calls.pop() === "recheck", "a header action runs");

  // rows
  const a = rowOf(panel, "Alpha");
  ok(a.querySelector("summary").textContent === "Does alpha.Mind the gap.Details" && a.querySelector(".cdbx-caution").textContent.indexOf("Mind the gap.") === 0 && !a.querySelector("details").open, "sentence and caution are the summary of a closed Details");
  ok(rowState(a) === "Off" && !rowOf(panel, "Beta").querySelector("details") && rowOf(panel, "Beta").querySelector(".cdbx-tag").textContent === "Restart", "state text; a row without details has no fold; a restart row carries the tag");
  a.querySelector(".cdbx-switch").click(); await sleep(20);
  ok(rowState(a) === "On - ready" && calls.pop() === "a=true", "a flip writes once and the state names the fact: " + rowState(a));
  window.__tFail = true;
  a.querySelector(".cdbx-switch").click(); await sleep(20);
  window.__tFail = false; calls.pop();
  ok(a.querySelector(".cdbx-switch").getAttribute("aria-checked") === "true" && !a.querySelector(".cdbx-switch").disabled && document.querySelector(".cdbx-toast").textContent === "Could not: disk full", "a refused write leaves the switch where it was");
  kept.a.hold("Off while something else is on");
  ok(a.querySelector(".cdbx-switch").disabled && rowState(a) === "Off while something else is on", "a held switch is blocked and says why");
  kept.a.hold("");
  ok(!a.querySelector(".cdbx-switch").disabled && rowState(a) === "On - ready", "and is free again");
  const g = rowOf(panel, "Gamma"), seen = window.__revealCalls.length;
  ok(g.querySelector(".cdbx-switch").disabled && /Set in your overrides file\. Open the file$/.test(g.textContent), "a locked row says where the value is: " + g.textContent);
  btn(g, "Open the file").click(); await sleep(20);
  ok(window.__revealCalls[seen] === "config-jsonc:open", "and its link opens that file");
  const d = rowOf(panel, "Delta");
  ok(d.querySelector(".cdbx-cus-st.cdbx-cus-ok").textContent === "OK" && !!d.querySelector("h4") && d.querySelector("pre").textContent === "echo zebra" && !!d.querySelector("dl.cdbx-mono dd") && !!d.querySelector("a[target=_blank][rel~=noopener]"), "a status row with its pill, and every kind of Details block");
  btn(d, "Do it").click();
  ok(calls.pop() === "block", "a button in Details runs");

  // restart
  rowOf(panel, "Beta").querySelector(".cdbx-switch").click(); await sleep(20);
  ok(rowState(rowOf(panel, "Beta")) === "On after a restart" && noticeText(panel, "restart") === "Restart Claude to apply your change Beta" && !btn(panel, "Restart now").hidden, "a restart row: its state, one notice naming it, Restart now in the header: " + noticeText(panel, "restart"));
  panel = await open();
  ok(/Beta/.test(noticeText(panel, "restart")), "still owed when the page is opened again");
  rowOf(panel, "Beta").querySelector(".cdbx-switch").click(); await sleep(20);
  ok(noticeText(panel, "restart") === "" && btn(panel, "Restart now").hidden, "back to the running value: owed no more");
  page.notice("policy", { tone: "warn", title: "Managed", text: "By policy." });
  page.notice("policy", { title: "Managed", text: "Twice." });
  ok(panel.querySelectorAll('[data-cdbx-notice="policy"]').length === 1 && panel.querySelector(".cdbx-notice").classList.contains("cdbx-info"), "a notice with the same key replaces the first");
  page.notice("policy", null);
  ok(!panel.querySelector(".cdbx-notice"), "and null takes it away");

  // a switch that cannot be used yet, a hidden one, a plain redraw
  kept.a.block("Add something first");
  ok(rowOf(panel, "Alpha").querySelector(".cdbx-switch").disabled && rowOf(panel, "Alpha").querySelector(".cdbx-switch").title === "Add something first" && rowState(rowOf(panel, "Alpha")) === "On - ready", "a blocked switch keeps its state, the reason is its tooltip");
  kept.a.block("");
  ok(!rowOf(panel, "Alpha").querySelector(".cdbx-switch").disabled, "and is free again");
  let gone = 0;
  const probe = page.section({ id: "probe", title: "Probe" });
  probe.toggle(spec("g", { title: "Ghost", answer: { ok: false, error: "Linux only" }, hideIf: function (r) { return !r.ok; }, onGone: function () { gone++; } }));
  const tagless = probe.toggle(spec("n", { title: "No tag", restartOwed: function (on) { return on; }, restartTag: false }));
  await sleep(20);
  ok(gone === 1 && shownRows(panel).indexOf("Ghost") < 0, "a switch that is not for this computer says so to its page");
  tagless.toggle.click(); await sleep(20);
  ok(!tagless.row.node.querySelector(".cdbx-tag") && rowState(tagless.row.node) === "On after a restart" && /No tag/.test(noticeText(panel, "restart")), "restartTag false: no tag, the rest as usual");
  tagless.toggle.click(); await sleep(20);

  // cards, loose rows, values, a section that hides itself
  const box = probe.card("mine"), inner = box.node.appendChild(document.createElement("div"));
  const c1 = box.row({ title: "Card head", sentence: "x", details: ["y"] }), c2 = box.row({ title: "Card child", key: "child", sentence: "z", details: ["w"] }, inner);
  c1.setValue("Ctrl+Alt+9");
  const loose = probe.looseRow({ title: "Loose", sentence: "Not for the search." });
  await type("ctrl+alt+9");
  ok(shownRows(panel).join("|") === "Card head|Loose" && !box.node.hidden, "a row is found by what its control holds; a loose row is left to the page: " + shownRows(panel).join("|"));
  loose.node.remove();
  await type("alpha");
  ok(box.node.hidden, "a card none of whose rows match goes with them");
  await type("");
  ok(!box.node.hidden && c2.node.parentNode === inner, "and comes back; a row can sit inside the card");
  probe.show(false); await sleep(10);
  ok(probe.node.hidden, "a section can hide itself");
  probe.show(true); await sleep(10);
  ok(!probe.node.hidden && probe.isOpen(), "and show again");
  c2.fold.open = true;
  c2.fold.querySelector("summary").focus();
  let fresh = null;
  page.keep(function () { c2.node.remove(); page.rows.splice(page.rows.indexOf(c2), 1); fresh = box.row({ title: "Card child renamed", key: "child", sentence: "z", details: ["w"] }, inner); });
  ok(fresh.fold.open && document.activeElement === fresh.fold.querySelector("summary"), "keep: a redrawn row has its Details open and the focus again, by its key");
  page.goTo({ rowKey: "child" }); await sleep(20);
  ok(fresh.node.classList.contains("cdbx-flash"), "a link can name a row by its key");
  probe.remove();
  ok(!rowOf(panel, "Card head"), "a removed section takes its rows along");

  // two-click confirm, in a section heading
  const two = sect(panel, "two"), clr = two.querySelector(".cdbx-sec-act button");
  clr.click();
  ok(clr.textContent === "Click again to clear" && calls.indexOf("clear") < 0 && !two.open, "the first click only arms, and does not fold the section");
  clr.click();
  ok(calls.pop() === "clear" && clr.textContent === "Clear" && !clr.classList.contains("cdbx-armed"), "the second runs");
  clr.click(); await sleep(6200);
  ok(clr.textContent === "Clear" && calls.indexOf("clear") < 0, "an armed button disarms by itself");

  // sections: fold, and remembered for the page
  ok(!two.open && sect(panel, "one").open, "sections open as declared");
  two.querySelector("summary").click();
  sect(panel, "one").querySelector("summary").click();
  ok(two.open && !sect(panel, "one").open, "a click on the heading folds and unfolds");
  panel = await open();
  ok(sect(panel, "two").open && !sect(panel, "one").open, "remembered when the page is opened again");
  const ed = btn(rowOf(panel, "Epsilon"), "Edit");
  ed.click();
  ok(ed.textContent === "Hide" && ed.getAttribute("aria-expanded") === "true" && document.activeElement === kept.ed.input, "Edit opens the text and goes into it");
  kept.ed.input.value = "new"; kept.ed.save.click();
  ok(calls.pop() === "save:new" && kept.ed.save.disabled, "Save hands the text over and waits");
  await sleep(30);
  ok(!kept.ed.save.disabled, "until the page says done");
  kept.ed.say("Could not save.");
  ok(kept.ed.box.querySelector(".cdbx-said[role=status]").textContent === "Could not save.", "the editor has a status line");
  sect(panel, "one").querySelector("summary").click();
  sect(panel, "two").querySelector("summary").click();

  // search
  const fold = function (t) { return rowOf(panel, t).querySelector("details"); };
  fold("Gamma").open = true;
  await type("does ALPHA");
  ok(shownRows(panel).join("|") === "Alpha" && !fold("Alpha").open, "every word, any case, in the visible text: the row stays closed: " + shownRows(panel).join("|"));
  await type("gap");
  ok(shownRows(panel).join("|") === "Alpha", "the caution is searched");
  await type("hiddenword");
  ok(shownRows(panel).join("|") === "Alpha", "so are the row's keywords");
  await type("zebra");
  ok(shownRows(panel).join("|") === "Alpha|Delta" && fold("Alpha").open && fold("Delta").open, "a hit only inside Details opens them: " + shownRows(panel).join("|"));
  ok(!!CSS.highlights.get("cdbx-find") && CSS.highlights.get("cdbx-find").size === 2, "and marks it: " + (CSS.highlights.get("cdbx-find") || {}).size);
  ok(sect(panel, "two").hidden && sect(panel, "three").hidden && sect(panel, "one").querySelector(".cdbx-sec-n").textContent === "2 of 4", "sections without a hit hide, the number says how many: " + sect(panel, "one").querySelector(".cdbx-sec-n").textContent);
  ok(panel.querySelector(".cdbx-vh[role=status]").textContent === "2 results", "the count is announced");
  await type("epsilon");
  ok(sect(panel, "two").open && !sect(panel, "two").hidden && panel.querySelector(".cdbx-subh").hidden, "a hit opens its closed section; an empty sub-heading hides");
  await type("quokka");
  ok(!sect(panel, "three").hidden && matchCalls[matchCalls.length - 1] === "quokka" && panel.querySelector(".cdbx-nohit").hidden, "a section with its own matcher is asked, and its hits count");
  await type("zebra");
  await type("");
  ok(!fold("Alpha").open && !fold("Delta").open && fold("Gamma").open, "clearing closes what the search opened, and nothing else");
  await type("epsilon");
  await type("");
  ok(!sect(panel, "two").open && sect(panel, "one").open && !CSS.highlights.get("cdbx-find"), "and puts every section back, without marks");
  ok(sect(panel, "three").querySelector(".cdbx-sec-n").textContent === "9" && !sect(panel, "three").hidden, "a section's own total is shown");

  // deep link to a row
  sect(panel, "one").querySelector("summary").click();
  panel = await open({ rowTitle: "Delta" });
  ok(sect(panel, "one").open && fold("Delta").open && rowOf(panel, "Delta").classList.contains("cdbx-flash"), "a link to a row opens its section and Details");
  ok(document.activeElement === fold("Delta").querySelector("summary"), "and the focus is in that row");
  sect(panel, "one").querySelector("summary").click(); sect(panel, "one").querySelector("summary").click();
  kept.s.show(false); await sleep(10);
  ok(shownRows(panel).indexOf("Delta") < 0 && sect(panel, "one").querySelector(".cdbx-sec-n").textContent === "3", "a row that is not for this computer goes and is not counted");

  // reset
  const say = function () { return panel.querySelector(".cdbx-foot-say").textContent; };
  const resets = function () { return ["Reset this page", "Reset all Extra settings"].map(function (t) { return btn(panel, t); }); };
  for (const entries of [[], [{ label: "Theme", atDefault: true }]]) {
    panel = await open();
    fakeReset({ entries: entries, nothing: true }, { ok: true, results: [] });
    resets()[0].focus(); resets()[0].click(); await sleep(30);
    ok(say() === "Nothing to reset." && window.__resetCalls.join() === "preview:themes" && !noticeText(panel, "reset") && !resets()[0].disabled,
       "nothing to reset, " + entries.length + " stored default(s): said next to the button, no system dialog: " + window.__resetCalls.join());
    ok(document.activeElement === resets()[0], "and the focus stays on the button");
  }
  let finish = null;
  fakeReset({}, function () { return new Promise(function (r) { finish = r; }); });
  resets()[1].click(); await sleep(30);
  ok(window.__resetCalls.join() === "preview:all,apply:all:t1" && say() === "", "Reset all asks for all, with the preview's token: " + window.__resetCalls.join());
  ok(resets().every(function (x) { return x.disabled; }), "both buttons are disabled while the question is open");
  panel = await open();
  ok(resets().every(function (x) { return x.disabled; }), "also after leaving the page and coming back");
  finish({ ok: false, cancelled: true }); await sleep(30);
  ok(!noticeText(panel, "reset") && say() === "" && resets().every(function (x) { return !x.disabled; }), "cancelled: nothing is said, the buttons work again");

  document.querySelector(".cdbx-toast").textContent = "";
  fakeReset({}, { ok: false, cancelled: true });
  resets()[0].focus(); resets()[0].click(); await sleep(30);
  ok(!noticeText(panel, "reset") && say() === "" && document.querySelector(".cdbx-toast").textContent === "" && !resets()[0].disabled && document.activeElement === resets()[0],
     "cancelled on the page: nothing is said, the focus is back on the button");

  // [name, answer, notice, info style, restart notice]
  const T = [
    ["done", { ok: true, results: [{ label: "Alpha", state: "done" }], backupDir: "/b/1" }, /^Reset\. A copy of your old settings is in \/b\/1\.What was reset \(1\)Alpha: back to default\.$/, true, ""],
    ["no backup", { ok: true, results: [{ label: "Alpha", state: "done" }], backupDir: "" }, /^Reset\.What was reset/, true, ""],
    ["restart", { ok: true, restart: true, results: [{ label: "Zeta", state: "restart" }], backupDir: "/b/1" }, /Zeta: back to default after a restart\.$/, true, "Restart Claude to apply your change Zeta"],
    ["restart, then done", { ok: true, results: [{ label: "Zeta", state: "done" }] }, /Zeta: back to default\.$/, true, ""],
    ["waiting", { ok: true, pending: true, results: [{ label: "Alpha", state: "done" }, { label: "Quick write keys", state: "waiting", reason: "GNOME asks." }], backupDir: "/b/1" }, /^Not everything is reset yet\. A copy of your old settings is in \/b\/1\.Quick write keys: GNOME asks\.What was reset \(1\)/, true, ""],
    ["failed", { ok: true, failed: true, pending: true, results: [{ label: "Alpha", state: "failed", reason: "disk full" }], backupDir: "/b/1" }, /^Some values could not be reset\. .*Alpha could not be reset: disk full$/, false, ""],
    ["changed", { ok: false, changed: true, error: "Something changed." }, /^Nothing was reset\. Something changed\. Press the reset button to see it\.$/, false, ""],
    ["busy", { ok: false, busy: true, error: "A reset is already running." }, /^Nothing was reset\. A reset is already running\.$/, false, ""],
    ["held after a declined dialog", { ok: false, busy: true, error: "You just said no. Try again in 30 seconds." }, /^Nothing was reset\. You just said no\. Try again in 30 seconds\.$/, false, ""],
    ["error", { ok: false, error: "cannot write" }, /^Could not reset\. cannot write$/, false, ""],
    ["error after the backup", { ok: false, error: "cannot write", backupDir: "/b/2" }, /^Could not reset\. cannot write A copy of your old settings is in \/b\/2\.$/, false, ""],
    ["no answer", undefined, /^Could not reset\. no response from the main process$/, false, ""],
    ["rejected", function () { return Promise.reject(new Error("gone")); }, /^Could not reset\. gone$/, false, ""]
  ];
  for (const [name, answer, want, info, restart] of T) {
    panel = await open();
    fakeReset({}, answer);
    saved.a = !saved.a;
    const before = rowState(rowOf(panel, "Alpha"));
    resets()[0].click(); await sleep(80);
    const n = panel.querySelector('[data-cdbx-notice="reset"]');
    ok(!!n && want.test(n.textContent) && n.classList.contains("cdbx-info") === info, "reset, " + name + ": " + (n && n.textContent));
    ok(document.activeElement === n && resets().every(function (x) { return !x.disabled; }), "reset, " + name + ": the notice has the focus, the buttons work again");
    ok(window.__resetCalls.length === 2, "reset, " + name + ": asked once, no retry: " + window.__resetCalls.join());
    ok(noticeText(panel, "restart") === restart, "reset, " + name + ": restart notice: " + (noticeText(panel, "restart") || "none"));
    ok((rowState(rowOf(panel, "Alpha")) !== before) === !!(answer && answer.ok), "reset, " + name + ": the rows are " + (answer && answer.ok ? "read again" : "left alone"));
  }
  panel = await open();
  ok(!noticeText(panel, "reset"), "the result is gone when the page is opened again");
  window.cdbExtra.resetPreview = function () { return Promise.resolve({ ok: false, error: "unreadable file" }); };
  resets()[0].click(); await sleep(30);
  ok(noticeText(panel, "reset") === "Could not reset. unreadable file", "a failed preview: " + noticeText(panel, "reset"));
  window.cdbExtra.resetPreview = function () { throw new Error("bad bridge"); };
  resets()[0].click(); await sleep(30);
  ok(noticeText(panel, "reset") === "Could not reset. bad bridge" && !resets()[0].disabled, "a bridge that throws: " + noticeText(panel, "reset"));
  // The dialog was answered after the user left the page.
  fakeReset({}, function () { return new Promise(function (r) { finish = r; }); });
  resets()[0].click(); await sleep(30);
  document.getElementById("row-account").click(); await sleep(20);
  finish({ ok: true, results: [{ label: "Alpha", state: "done" }], backupDir: "/b/3" }); await sleep(30);
  ok(!document.querySelector(".cdbx-panel") && document.querySelector(".cdbx-toast").textContent === "Reset. A copy of your old settings is in /b/3.", "answered after the page was left: a toast says it");

  // footers: [config, lines, note, has Reset this page]
  const SHAPES = [
    [{ saved: "config-jsonc" }, ["Saved by this page=claude-desktop-extra.jsonc"], /same file/, true],
    [{ files: [{ label: "Your providers", name: "custom-models-dir", path: "<userData>/custom-models", dir: true }] }, ["Saved by this page=claude-desktop-extra.json", "Your own overrides=claude-desktop-extra.jsonc", "Your providers=custom-models"], /wins and locks/, true],
    [{ nothing: "This page stores nothing. Undo is under Manual setup." }, [], /^This page stores nothing/, false],
    [{ own: true, note: "Use Clear all above.", files: [{ label: "Saved by this page", name: "deploy-config", path: "/x/Claude/c.json" }] }, ["Saved by this page=c.json"], /^Use Clear all above\.$/, false]
  ];
  for (const [cfg, lines, note, own] of SHAPES) {
    footer = cfg;
    panel = await open();
    ok(footLines(panel).join("|") === lines.join("|") && note.test(panel.querySelector(".cdbx-foot > p").textContent) && !!resets()[0] === own && !!resets()[1],
       "footer " + JSON.stringify(cfg).slice(0, 60) + ": " + footLines(panel).join("|") + " - " + panel.querySelector(".cdbx-foot > p").textContent);
  }
  const P = window.cdbExtra.paths, W = "C:\\Users\\u\\Claude";
  window.cdbExtra.paths = stub({ ok: true, paths: { json: W + "\\claude-desktop-extra.json", jsonc: W + "\\claude-desktop-extra.jsonc", userData: W } });
  footer = SHAPES[1][0];
  panel = await open();
  ok(panel.querySelectorAll(".cdbx-file code")[2].textContent === W + "\\custom-models" && !!panel.querySelector('[aria-label="Open custom-models"]'), "Windows paths: " + panel.querySelectorAll(".cdbx-file code")[2].textContent);
  window.cdbExtra.paths = P;
  delete window.cdbExtra.resetPreview;
  footer = {};
  panel = await open();
  ok(!btn(panel, "Reset this page") && !btn(panel, "Reset all Extra settings") && footLines(panel).length === 2, "an older preload without the reset calls: no buttons, the lines stay");

  window.__testPage = null;
}

// claude.ai's own stylesheets and a theme of ours are loaded next to ours.
async function frameHostile(themesItem) {
  const kit = window.__kit;
  window.__testPage = function (panel, target) {
    const page = kit.framePage(panel, { kind: "themes", lead: "One sentence.", about: ["About."], target: target });
    const sec = page.section({ id: "one", title: "First" }), row = sec.row({ title: "Alpha", sentence: "Does alpha.", details: [{ h: "Head" }, "More."] });
    row.editor({ label: "Text", value: "old", onSave: function () {} });
    row.control(kit.selectBox("Pick", [{ value: "", text: "None" }], ""));
    row.below(document.createElement("input")).className = "cdbx-input";
    sec.sub("Group");
    sec.row({ title: "Beta", sentence: "Does beta." });
    page.footer({});
  };
  themesItem.click();
  await sleep(100);
  const panel = document.querySelector(".cdbx-panel");
  btn(panel, "Edit").click();
  rowOf(panel, "Alpha").querySelector("details").open = true;
  const seen = function (n) { return !!n && n.getClientRects().length > 0 && n.checkVisibility({ visibilityProperty: true }); };
  [["the header", ".cdbx-head"], ["the heading", ".cdbx-head h1"], ["the lead", ".cdbx-lead"], ["a section heading", ".cdbx-sec-t"], ["a row", ".cdbx-row"], ["the Details text", ".cdbx-foldbody h4"],
    ["a sub-heading", ".cdbx-subh"], ["the footer's files", ".cdbx-file code"], ["the reset buttons", ".cdbx-footact button"]].forEach(function (x) {
    ok(seen(panel.querySelector(x[1])), "hostile element rules: " + x[0] + " is visible");
  });
  const layout = [["a section heading", ".cdbx-sec-h", "flex"], ["the header", ".cdbx-head", "flex"], ["a row", ".cdbx-row", "flex"], ["a row's sentence", ".cdbx-rowfold > summary", "block"], ["the footer's lines", ".cdbx-file", "flex"]];
  const checks = panel.appendChild(document.createElement("ul"));
  checks.className = "cdbx-jira-checks";
  layout.concat([["a list with a class of its own", ".cdbx-jira-checks", "flex"]]).forEach(function (x) {
    const n = panel.querySelector(x[1]), c = getComputedStyle(n);
    ok(c.display === x[2] && c.position !== "absolute", "and keeps our layout: " + x[0] + ": " + c.display);
  });
  checks.remove();
  document.getElementById("row-account").focus();
  [["search box", ".cdbx-search"], ["text field", "input.cdbx-input"], ["editor", ".cdbx-area"], ["select", ".cdbx-select"]].forEach(function (x) {
    const c = getComputedStyle(panel.querySelector(x[1]));
    ok(parseFloat(c.borderTopWidth) >= 1 && alphaOf(c.borderTopColor) > 0.15 && alphaOf(c.backgroundColor) > 0.03, "with a theme: the " + x[0] + " has a border and a fill: " + c.borderTopColor + " / " + c.backgroundColor);
  });
  ok(alphaOf(getComputedStyle(document.querySelector("input[data-settings-search]")).backgroundColor) === 0, "and claude.ai's own field keeps the theme's look");

  // A theme change from outside the page.
  const before = panel.style.getPropertyValue("--cdbx-surface");
  // Headless virtual time starts a transition and never ends it: the end is sent.
  const watch = panel.querySelector(".cdbx-themewatch");
  if (watch) void getComputedStyle(watch).backgroundColor;
  const st = document.body.appendChild(document.createElement("style"));
  st.textContent = ":root{--bg-100:120 50% 80%;--text-000:0 0% 5%} .dialog{background:rgb(1,2,3)!important}";
  const ran = watch ? watch.getAnimations().length : 0;
  ok(ran > 0, "a theme changed elsewhere starts the watcher's transition (" + ran + ")");
  if (watch) watch.dispatchEvent(new Event("transitionend"));
  ok(before !== "rgb(1,2,3)" && panel.style.getPropertyValue("--cdbx-surface") === "rgb(1,2,3)", "a theme changed elsewhere: the panel measures its surface again: " + before + " -> " + panel.style.getPropertyValue("--cdbx-surface"));
  btn(panel, "Open").click();
  window.cdbExtra.reveal = function () { return Promise.resolve({ ok: false, error: "x" }); };
  btn(panel, "Folder").click();
  await sleep(30);
  const t = getComputedStyle(document.querySelector(".cdbx-toast"));
  ok(alphaOf(t.backgroundColor) === 1 && t.backgroundColor !== t.color, "a toast is opaque: " + t.backgroundColor + " with " + t.color);
  window.__testPage = null;
}

// The tab layout: our page in the place of upstream's, below the tabs.
async function tabLayout(items) {
  ok(items.length === LABELS.length, "tabs: our items are added (" + items.length + ")");
  if (!items.length) return;
  items[0].click();
  await sleep(100);
  const panel = document.querySelector(".cdbx-panel"), pane = document.getElementById("pane");
  ok(!!panel && getComputedStyle(pane).display === "none", "tabs: upstream's page is hidden");
  ok(getComputedStyle(document.getElementById("searchwrap")).display !== "none", "tabs: the search box in front of the tabs stays");
  ok(!!panel && !!(navbox().compareDocumentPosition(panel) & Node.DOCUMENT_POSITION_FOLLOWING), "tabs: our page is below the tabs");
  const cur = document.getElementById("row-desktop-app");
  // The strip follows our tab, and nothing around it moves.
  {
    const strip = document.querySelector(".tabs-scroller"), around = document.querySelector(".tabs-body");
    const inView = function (n) { const t = n.getBoundingClientRect(), b = strip.getBoundingClientRect(); return t.left >= b.left - 1 && t.right <= b.right + 1; };
    const top = around.scrollTop, left = around.scrollLeft;
    strip.scrollLeft = 0;
    ok(strip.scrollWidth > strip.clientWidth && !inView(items[5]), "tabs: the strip is longer than the window");
    items[5].click();
    await sleep(60);
    const at = strip.scrollLeft;
    ok(inView(items[5]) && at > 0 && around.scrollTop === top && around.scrollLeft === left && document.scrollingElement.scrollLeft === 0, "tabs: our tab is scrolled into view, by the strip alone: " + at);
    items[5].click();
    await sleep(60);
    ok(strip.scrollLeft === at, "tabs: a tab in view does not move the strip");
    strip.style.direction = "rtl";
    strip.scrollLeft = 0;
    items[7].click();
    await sleep(60);
    ok(inView(items[7]) && strip.scrollLeft < 0, "tabs: the same from right to left: " + strip.scrollLeft);
    strip.style.direction = "";
    items[0].click();
    await sleep(60);
    // "Extra" is on the text line of the tabs beside it.
    const base = function (n) { const m = n.appendChild(document.createElement("i")); m.style.cssText = "display:inline-block;width:0;height:0"; const y = m.getBoundingClientRect().bottom; m.remove(); return y; };
    const word = document.querySelector('[role="tablist"] .cdbx-navgroup'), off = base(word) - base(cur);
    ok(!!word && Math.abs(off) <= 1, "tabs: \"Extra\" sits on the tabs' text line: " + off + " px");
  }
  ok(items[0].hasAttribute("data-active") && items[0].getAttribute("aria-selected") === "true" && !cur.hasAttribute("data-active") && items.every(function (i) { return i.tabIndex === 0; }),
     "tabs: our tab has upstream's selected look, and Tab reaches ours");
  document.getElementById("row-account").click();
  await sleep(30);
  ok(cur.hasAttribute("data-active") && cur.getAttribute("aria-selected") === "true" && !items[0].hasAttribute("data-active"), "tabs: the look is given back");
  ok(!document.querySelector(".cdbx-panel") && getComputedStyle(pane).display !== "none", "tabs: a tab of upstream brings its page back");
  // Without the build hook: by structure, and never the search box.
  pane.removeAttribute("data-perf-region");
  items[0].click();
  await sleep(100);
  ok(getComputedStyle(pane).display === "none" && getComputedStyle(document.getElementById("searchwrap")).display !== "none", "tabs: the same without the build hook");
  // A bigger neighbour of the nav that is not the page: only the build hook knows.
  document.getElementById("row-account").click();
  await sleep(30);
  const decoy = document.querySelector(".tabs-body").insertBefore(document.createElement("div"), document.querySelector(".tabs-body").firstChild);
  decoy.style.cssText = "flex:none;height:1400px";
  const taken = async function () {
    items[0].click();
    await sleep(100);
    const got = [pane, decoy].filter(function (n) { return getComputedStyle(n).display === "none"; });
    document.getElementById("row-account").click();
    await sleep(30);
    return got.length === 1 ? (got[0] === pane ? "page" : "decoy") : String(got.length);
  };
  ok(await taken() === "decoy", "tabs: by structure alone the bigger element is taken");
  pane.setAttribute("data-perf-region", "settings_panel");
  ok(await taken() === "page", "tabs: the build hook wins over the structure");
  document.querySelector(".tabs-body").setAttribute("data-perf-region", "settings_panel");
  ok(await taken() === "page", "tabs: two hooks: the one around the nav is not the page");
}

// What happens around a page: a change during a search, an answer that comes late, a
// Settings page that upstream renders again, and what a screen reader is told.
async function latePages(items) {
  const at = function () { return document.querySelector(".cdbx-panel"); };
  const h1 = function () { const n = document.querySelector(".cdbx-panel .cdbx-h1"); return n ? n.textContent : ""; };
  const open = async function (n) { document.getElementById("row-account").click(); await sleep(20); items[n].click(); await sleep(140); return at(); };
  const titlesIn = function (id) { return Array.from(sect(at(), id).querySelectorAll(".cdbx-row")).filter(function (r) { return r.checkVisibility(); }).map(function (r) { return r.querySelector(".cdbx-title-t").textContent; }).join(); };
  const badge = function (id) { return sect(at(), id).querySelector(".cdbx-sec-n").textContent; };
  const real = { read: window.cdbExtra.cuStatusRead, set: window.cdbExtra.cuBackgroundSet, status: window.__cusState };

  // --- Clear, and a new value, while a search is on
  await open(6);
  await type("100");
  let sw = rowOf(sect(at(), "switches"), "1001").querySelector(".cdbx-switch");
  sw.click();
  await sleep(60);
  ok(titlesIn("overrides") === "1001" && sw.isConnected && sw.checkVisibility() && sw.getAttribute("aria-checked") === "true", "Anthropic, searched: a flag that is set is listed above, and its row stays where it was clicked");
  await open(6);
  await type("1001");
  ok(titlesIn("overrides") === "1001" && !sect(at(), "switches").checkVisibility(), "  searched anew: once, under Your overrides");
  btn(rowOf(sect(at(), "overrides"), "1001"), "Clear").click();
  await sleep(60);
  ok(titlesIn("switches") === "1001" && badge("switches") === "1 of 2" && !sect(at(), "overrides").checkVisibility(), "Anthropic, searched: Clear brings the flag back under Switches: " + titlesIn("switches") + ", " + badge("switches"));
  await open(7);
  await type("inferenceGatewayBaseUrl");
  const keyed = function (id) { return Array.from(sect(at(), id).querySelectorAll(".cdbx-row")).filter(function (r) { return r.checkVisibility() && /inferenceGatewayBaseUrl/.test(r.querySelector(".cdbx-foldbody").textContent); }); };
  ok(keyed("set").length === 1 && !keyed("keys-connection").length, "Deployment, searched: the set key is under Set");
  btn(keyed("set")[0], "Clear").click();
  await sleep(80);
  ok(!keyed("set").length && keyed("keys-connection").length === 1, "Deployment, searched: Clear brings the key back in its group");
  const box = keyed("keys-connection")[0].querySelector("input");
  box.focus(); box.value = "https://gw.example"; box.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
  await sleep(80);
  ok(keyed("set").length === 1 && keyed("set")[0].querySelector("input").value === "https://gw.example", "Deployment, searched: a key that is set is listed under Set at once");

  // --- a deep link whose row comes late
  for (const [n, act, stays] of [["typing", function (p) { const s = p.querySelector(".cdbx-search"); s.focus(); s.value = "c"; s.dispatchEvent(new Event("input", { bubbles: true })); return s; }, true],
    ["a click", function (p) { const s = p.querySelector(".cdbx-about summary, .cdbx-h1"); s.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })); s.focus(); return s; }, true],
    ["a key", function (p) { const s = p.querySelector(".cdbx-search"); s.focus(); s.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true })); return s; }, true],
    ["nothing", function (p) { return p.querySelector(".cdbx-search"); }, false]]) {
    document.getElementById("row-account").click();
    await sleep(20);
    let answer = null;
    window.cdbExtra.cuStatusRead = function () { return new Promise(function (res) { answer = function () { res(window.__cusState); }; }); };
    window.__cdbExtraOpen("cowork", "cloud");
    await sleep(60);
    const to = act(at());
    answer();
    await sleep(80);
    const row = rowOf(at(), "Cloud tasks can use this computer");
    ok(stays ? document.activeElement === to : row.contains(document.activeElement), "a deep link that waits for its row, meanwhile " + n + ": the focus " + (stays ? "stays" : "goes to the row"));
    window.cdbExtra.cuStatusRead = real.read;
  }

  // --- Computer Use: the cloud row by cause
  for (const [status, cloud, want] of [["ok", "ok", "Tasks in Anthropic's cloud can use this screen."], ["action", "needs", "Tasks in Anthropic's cloud need one more permission to use this screen."],
    ["action", "noseat", "Tasks in Anthropic's cloud need one more permission to use this screen."], ["action", "register", "Tasks in Anthropic's cloud need one more step to use this screen; see Details."],
    ["action", "key-owner", "Tasks in Anthropic's cloud need one more step to use this screen; see Details."], ["na", "notpm", "Tasks in Anthropic's cloud cannot use this screen; see Details."],
    ["na", "held", "Tasks in Anthropic's cloud cannot use this screen; see Details."], ["unknown", "unreported", "Claude does not know yet whether tasks in Anthropic's cloud can use this screen."]]) {
    window.__cusState = { ok: true, mode: "1p", rows: window.__cusRows(undefined, { status: status, fact: "the reason", note: "n" }), actions: {}, setup: { cloud: cloud } };
    await open(3);
    const one = rowOf(at(), "Cloud tasks").querySelector(".cdbx-one").textContent.replace(/Details$/, "").trim();
    ok(one === want && /the reason/.test(rowOf(at(), "Cloud tasks").textContent), "Cloud tasks, " + status + " / " + cloud + ": " + one);
  }
  // The profile that runs is in the command.
  window.__cusState = Object.assign({}, window.__cusState, { diagnose: "claude-desktop --diagnose --profile=work" });
  await open(3);
  ok(/run claude-desktop --diagnose --profile=work in a terminal\./.test(at().querySelector(".cdbx-about").textContent), "Computer Use: the report command names the profile");
  window.__cusState = Object.assign({}, window.__cusState, { setup: { cloud: "keyless", vm: "ok" } });
  await open(2);
  const all = at().textContent.match(/claude-desktop --diagnose( --profile=work)?/g);
  ok(all.length >= 2 && all.every(function (t) { return /work$/.test(t); }), "Cowork: every report command names the profile: " + all.length);
  window.__cusState = Object.assign({}, window.__cusState, { diagnose: "claude-desktop --diagnose" });
  await open(2);
  window.__cusState = real.status;

  // --- an answer that comes after the user went on
  window.__cubgState = Object.assign({}, window.__cubgBase, { enabled: true, config: { enabled: true, kind: "x11", display: ":99" } });
  for (const [n, go, want] of [["Back", function () { btn(at(), "Back").click(); }, "Computer Use"], ["Themes", function () { items[0].click(); }, "Themes"], ["staying", function () {}, "Computer Use on a background display"]]) {
    await open(3);
    btn(rowOf(at(), "Computer Use on a background display"), "Set up").click();
    await sleep(80);
    let done = null;
    window.cdbExtra.cuBackgroundSet = function () { return new Promise(function (res) { done = res; }); };
    btn(at(), "Turn off").click();
    go();
    await sleep(80);
    done({ ok: true });
    await sleep(80);
    ok(h1().replace(/Experimental$/, "") === want, "Turn off, then " + n + ": the late answer leaves the page that is open: " + h1());
  }
  window.cdbExtra.cuBackgroundSet = real.set;
  window.__cubgState = Object.assign({}, window.__cubgBase);
  const clear = window.cdbExtra.deployClear;
  let cleared = null;
  window.cdbExtra.deployClear = function () { return new Promise(function (res) { cleared = res; }); };
  await open(7);
  const ca = btn(at(), "Clear all");
  ca.click(); ca.click();
  items[0].click();
  await sleep(80);
  cleared({ ok: true, cleared: 1 });
  await sleep(80);
  ok(h1() === "Themes", "Clear all on Deployment, then Themes: the same: " + h1());
  window.cdbExtra.deployClear = clear;

  // --- toasts are read out
  const toast = document.querySelector(".cdbx-toast");
  ok(!!toast && toast.getAttribute("role") === "status" && toast.getAttribute("aria-live") === "polite", "a message is announced politely");
  const set = window.cdbExtra.deployMode;
  window.cdbExtra.deployMode = function () { return Promise.resolve({ ok: false, error: "no" }); };
  await open(7);
  Array.from(at().querySelectorAll(".cdbx-seg-b")).filter(function (b) { return b.getAttribute("aria-pressed") !== "true"; })[0].click();
  await sleep(60);
  ok(toast.getAttribute("role") === "alert" && toast.classList.contains("cdbx-toast-bad"), "a problem is an alert");
  window.cdbExtra.deployMode = set;

  // --- every control has a name
  const nameOf = function (n) {
    const by = n.getAttribute("aria-labelledby");
    if (by) return by.split(" ").map(function (id) { const t = document.getElementById(id); return t ? t.textContent : ""; }).join(" ").trim();
    if (n.getAttribute("aria-label")) return n.getAttribute("aria-label").trim();
    if (n.labels && n.labels.length) return Array.from(n.labels).map(function (l) { return l.textContent; }).join(" ").trim();
    return /^(INPUT|SELECT|TEXTAREA)$/.test(n.tagName) ? "" : n.textContent.trim();
  };
  const NAMED = "input,select,textarea,button,[role=switch],[role=button],[role=group]";
  const nameless = function () { return Array.from(at().querySelectorAll(NAMED)).filter(function (n) { return !nameOf(n); }).map(function (n) { return n.tagName + "." + n.className; }); };
  window.__cmConfig = { ok: true, enabled: true, configured: true, lockedByJsonc: false, source: "default", surfaces: ["ccd", "code"], models: 1, webSearch: "", smallFastModel: "", searchConflict: "", subagentModel: "",
    announce: true, announceText: "", anthropicModels: [], presets: [{ id: "deepseek", label: "DeepSeek", baseUrl: "https://api.deepseek.com/anthropic", keyHint: "sk-..." }],
    providers: [{ id: "ds", baseUrl: "https://api.deepseek.com/anthropic", locked: false, keyOk: true, keySource: "secrets", effort: ["low", "max"], context: "1m",
      models: [{ id: "m1", alias: "claude-m1", name: "M1", description: "", vision: false, thinking: true, context: "1m", effort: ["low", "max"], effortDefault: "max", badge: "", agent: false }] }] };
  for (let i = 0; i < items.length; i++) {
    await open(i);
    Array.from(at().querySelectorAll("details")).forEach(function (d) { d.open = true; });
    if (i === 4) {
      at().querySelector(".cdbx-models-add-provider").click();
      at().querySelector(".cdbx-models-add").click();
      Array.from(at().querySelectorAll(".cdbx-models-card .cdbx-clear")).filter(function (b) { return b.textContent === "Edit"; }).forEach(function (b) { b.click(); });
      const list = window.cdbExtra.customModelsModelsList;
      window.cdbExtra.customModelsModelsList = function () { return Promise.resolve({ ok: true, source: "x", models: Array.from({ length: 14 }, function (_, k) { return { id: "f" + k }; }) }); };
      btn(at(), "Fetch models").click();
      await sleep(40);
      window.cdbExtra.customModelsModelsList = list;
      const forms = at().querySelectorAll(".cdbx-models-form");
      ok(forms.length === 4 && !!at().querySelector(".cdbx-models-filter"), "Models: all four forms and the fetched list are open: " + forms.length);
      const think = Array.from(at().querySelectorAll(".cdbx-models-form input[type=checkbox]")).filter(function (n) { return nameOf(n) === "Thinking"; })[0], group = at().querySelector(".cdbx-models-levels");
      ok(!!think && group.getAttribute("role") === "group" && nameOf(group) === "Effort levels", "Models: a checkbox is named by its label, the levels are a named group: " + nameOf(group));
      const ids = Array.from(document.querySelectorAll("[id]")).map(function (n) { return n.id; });
      ok(ids.length === new Set(ids).size, "Models: no id twice");
    }
    await sleep(60);
    ok(at().querySelectorAll(NAMED).length > 3 && nameless().length === 0, h1() + ": every control has a name (" + at().querySelectorAll(NAMED).length + "): " + nameless().slice(0, 6).join(" "));
  }

  // --- Settings is closed before the answer comes
  {
    const slow = window.cdbExtra.deployClear, host = document.querySelector('[role="dialog"]').parentNode, said = document.querySelector(".cdbx-toast");
    for (const hook of [true, false]) {
      const dlg = document.querySelector('[role="dialog"]'), pg = document.getElementById("panebody");
      if (hook) pg.setAttribute("data-perf-region", "settings_panel"); else pg.removeAttribute("data-perf-region");
      let end = null;
      window.cdbExtra.deployClear = function () { return new Promise(function (res) { end = res; }); };
      await open(7);
      const c = btn(at(), "Clear all");
      c.click(); c.click();
      dlg.remove();
      const had = diags.length;
      end({ ok: true, cleared: 2 });
      await sleep(80);
      ok(/^Cleared 2 keys/.test(said.textContent) && diags.length === had && !dlg.querySelectorAll(".cdbx-panel .cdbx-wait").length,
         "Settings closed " + (hook ? "with" : "without") + " the build hook: the late answer keeps its message, no log line: " + said.textContent + " " + diags.slice(had).join());
      host.appendChild(dlg);
      await sleep(150);
      items = ourItems();
    }
    document.getElementById("panebody").removeAttribute("data-perf-region");
    window.cdbExtra.deployClear = slow;
  }

  // --- upstream renders the Settings page again under our panel
  const mounts = function () { return diags.filter(function (d) { return /the settings page was rendered again under the Extra panel/.test(d); }).length; };
  await open(0);
  ok(mounts() === 0, "nothing was rendered again so far");
  const body = document.getElementById("panebody"), fresh = body.cloneNode(true);
  fresh.style.display = "";
  body.replaceWith(fresh);
  await sleep(120);
  items[5].click();
  await sleep(120);
  ok(document.querySelectorAll(".cdbx-panel").length === 1 && h1() === "Custom Shortcuts" && getComputedStyle(fresh).display === "none" && mounts() === 1, "only the content was replaced: hidden again, one panel, one line in the log: " + mounts());
  // A page that draws itself again finds it too.
  const again = fresh.cloneNode(true);
  again.style.display = "";
  await open(7);
  fresh.replaceWith(again);
  Array.from(at().querySelectorAll("button")).filter(function (b) { return b.textContent === "Clear all"; }).forEach(function (b) { b.click(); b.click(); });
  await sleep(150);
  ok(h1() === "Deployment" && document.querySelectorAll(".cdbx-panel").length === 1 && getComputedStyle(again).display === "none", "a page that redraws itself mounts again too");
  const pane = document.getElementById("pane"), next = pane.cloneNode(true);
  next.querySelectorAll(".cdbx-panel").forEach(function (n) { n.remove(); });
  next.querySelector("#panebody").style.display = "";
  pane.replaceWith(next);
  await sleep(120);
  ok(!at(), "the panel goes with the wrapper");
  items[1].click();
  await sleep(120);
  ok(!!at() && at().isConnected && h1() === "Community" && getComputedStyle(document.getElementById("panebody")).display === "none", "the wrapper was replaced: the next click mounts the panel again");
  document.getElementById("row-account").click();
  await sleep(30);
  ok(!at() && getComputedStyle(document.getElementById("panebody")).display !== "none", "and upstream's page comes back as usual");
}

// The downstream Windows build: Models is the only page, and the frame, the footer
// and the reset have to work for it.
async function frameWindows(modelsItem) {
  const kit = window.__kit || {}, W = "C:\\Users\\u\\Claude";
  ok(typeof kit.framePage === "function", "Windows: the page has the frame");
  if (typeof kit.framePage !== "function") return;
  window.cdbExtra.paths = stub({ ok: true, paths: { json: W + "\\claude-desktop-extra.json", jsonc: W + "\\claude-desktop-extra.jsonc", userData: W } });
  window.__testPage = function (panel, target) {
    const page = kit.framePage(panel, { kind: "models", lead: "One sentence.", target: target });
    page.section({ id: "one", title: "First" }).row({ title: "Alpha", sentence: "Does alpha.", details: ["More."] });
    page.footer({ files: [{ label: "Your providers", name: "custom-models-dir", path: "<userData>/custom-models", dir: true }] });
  };
  modelsItem.click();
  await sleep(60);
  let panel = await frameContract("Models", ["Saved by this page=claude-desktop-extra.json", "Your own overrides=claude-desktop-extra.jsonc", "Your providers=custom-models"]);
  await type("more");
  ok(shownRows(panel).join() === "Alpha" && panel.querySelector(".cdbx-rowfold").open, "Windows: the search opens Details");
  for (const [text, kind] of [["Reset this page", "models"], ["Reset all Extra settings", "all"]]) {
    fakeReset({}, { ok: true, results: [{ label: "Web search model", state: "done" }], backupDir: W + "\\extra-backups\\x" });
    btn(document.querySelector(".cdbx-panel"), text).click();
    await sleep(60);
    panel = document.querySelector(".cdbx-panel");
    ok(window.__resetCalls.join() === "preview:" + kind + ",apply:" + kind + ":t1" && noticeText(panel, "reset").indexOf("Reset. A copy of your old settings is in " + W) === 0,
       "Windows: " + text + ": " + noticeText(panel, "reset"));
  }
  window.__testPage = null;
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
  if (kind === "frame") {
    await framePanel(items[0]);
    return;
  }
  if (kind === "cowork") {
    await coworkPage(items[2]);
    return;
  }
  if (kind === "frame-windows") {
    await frameWindows(items[0]);
    return;
  }
  if (kind === "frame-hostile") {
    await frameHostile(items[0]);
    return;
  }
  if (kind === "tabs") {
    await tabLayout(items);
    return;
  }
  if (kind === "late") {
    await latePages(items);
    return;
  }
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
      ok(!!winCard && /Session header: x-opencode-session\./.test(winCard.querySelector(".cdbx-foldbody").textContent),
         "Windows: Models panel renders provider cards and session header state");
      const rcWin = winPanel && winPanel.querySelector("button.cdbx-models-prefer-rc-box[role=switch]");
      ok(!!rcWin && rcWin.getAttribute("aria-checked") === "true" && rcWin.disabled && !!rcWin.closest(".cdbx-row").querySelector(".cdbx-lock"),
         "Windows: a locked, on Prefer Remote Control switch is disabled and says where it is set");
      ok(!!winPanel && !/Deployment/.test(winPanel.textContent) && /use third-party inference; it replaces/.test(winPanel.querySelector(".cdbx-about").textContent),
         "Windows: no word of the Deployment page, which is not there");
      const rsBtn = winPanel && btn(winPanel, "Restart now");
      ok(!!rsBtn && !!rsBtn.title && !/systemd|launcher/.test(rsBtn.title), "Windows: the restart button does not speak of Linux: " + (rsBtn && rsBtn.title));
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
      await cuFrame(items[3]);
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
      await rowTitles(items);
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

// The "frame" scenario: the shipped page script, plus one line that hands out the
// frame's functions and lets the test draw its own page under the Themes item.
const FRAME_KIT = (src) => src.replace("  var PANELS = {\n    themes: renderThemes,",
  '  window.__kit = { framePage: typeof framePage === "function" ? framePage : null,\n' +
  '    selectBox: typeof selectBox === "function" ? selectBox : null, confirmButton: typeof confirmButton === "function" ? confirmButton : null };\n' +
  "  var PANELS = {\n    themes: function (p, t) { return (window.__testPage || renderThemes)(p, t); },")
  .replace("    models: renderModels,", "    models: function (p, t) { return (window.__testPage || renderModels)(p, t); },");

// The flag catalogue the app ships, read the way js/growthbook_overrides.js does.
function realFlagCatalog() {
  const src = readFileSync(join(ROOT, "js/growthbook_overrides.js"), "utf8");
  const a = src.indexOf("var TEMPLATE = ["), b = src.indexOf("].join", a);
  const lines = vm.runInNewContext(src.slice(a + "var TEMPLATE = ".length, b + 1));
  const re = /^\s*\/\/\s*"(\d+)"\s*:\s*[^,]*,\s*\/\/\s*(.*)$/;
  return lines.join("\n").split("\n").map((l) => l.match(re)).filter(Boolean).map((m) => {
    const note = m[2].replace(/\s+$/, "");
    return { id: m[1], note, valueFlag: note.indexOf("(value flag") >= 0, warn: /^DO NOT ENABLE/.test(note) ? note : "" };
  });
}

// What holdState() in js/custom_shortcuts_main.js says on niri, built from its own source.
const NIRI_TEXTS = (() => {
  const src = readFileSync(join(ROOT, "js/custom_shortcuts_main.js"), "utf8");
  const expr = (re) => { const m = src.match(re); if (!m) throw new Error("not in custom_shortcuts_main.js: " + re); return m[1]; };
  const ctx = { HOLD_WHERE: JSON.parse(expr(/var HOLD_WHERE = ("[^"]+");/)), role: { title: "Speak" }, p: { label: "F9" }, user: "Stop Computer Use" };
  return { step: vm.runInNewContext(expr(/else if \(stepFirst\) out\.line = ([^;]+);/), ctx), clash: vm.runInNewContext(expr(/return user \? (role\.title \+ [^;]+) : "";/), ctx) };
})();

// What js/custom_shortcuts_main.js itself answers while the helper of our Quick write is
// silent, cannot be started, or was given up: the module runs here, with status() as
// js/quick_write_wayland.js gives it in those states (tested in test-quick-write-adapter.mjs).
const HOLD_STATES = (() => {
  const src = readFileSync(join(ROOT, "js/custom_shortcuts_main.js"), "utf8"), req = createRequire(import.meta.url), none = join(tmpdir(), "cdb-no-such-dir");
  const read = (st, classes) => {
    const roles = {}, menu = { dictate: "right-control", talk: "right-control+right-shift", card: "right-option" };
    for (const r of Object.keys(menu)) roles[r] = { key: menu[r], label: "", source: "dropdown", bound: false, refused: "", code: "", owner: "", cost: "", text: "", wish: "", also: "" };
    const status = Object.assign({ wayland: true, provided: true, upstream: false, choice: false, usable: null, offered: true, failed: false, started: true, helperBroken: false, desktop: "niri", desktopKey: "", reason: "", caps: null,
      holdKeys: { classes: classes || null, confirm: false, defaults: null, asking: false, paused: false, roles } }, st);
    const electron = { app: { getPath: () => none, on() {}, whenReady: () => new Promise(() => {}) }, ipcMain: { handle() {}, removeHandler() {} }, BrowserWindow: {}, webContents: {}, globalShortcut: { isRegistered: () => false, register: () => false, unregister() {} } };
    const ctx = vm.createContext({ console, setTimeout, clearTimeout, Buffer, __cdbQuickWrite: { status: () => status },
      process: { platform: "linux", env: { XDG_SESSION_TYPE: "wayland", WAYLAND_DISPLAY: "wayland-1", XDG_CURRENT_DESKTOP: "niri", HOME: none }, on() {}, pid: 1, getuid: () => 1000 },
      require: (m) => (m === "electron" ? electron : req(m)) });
    vm.runInContext(src, ctx);
    return JSON.parse(JSON.stringify(ctx.__cdbCustomShortcuts._statePayload()));
  };
  return {
    silent: read({}),
    broken: read({ provided: false, helperBroken: true }),
    gaveUp: read({ usable: true, failed: true, reason: "wlroots-bridge failed 4 times (gave no answer)", caps: {} }, { "right-modifier": "shared", "modifier-pair": "shared", function: "taken" })
  };
})();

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
  .dialog-tabs { display: flex; flex-direction: column; width: 720px; height: 512px; }
  .tabs-body { display: flex; flex-direction: column; flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: 0 24px; }
  .tabs-band { display: flex; flex: none; height: 30px; } .tabs-search { height: 60px; } .tabs-scroller { overflow: hidden; }
  .tabs-pane { display: flex; flex-direction: column; flex: 1 0 auto; min-height: 560px; } .tab { flex: none; height: 32px; padding: 0 8px; } .tab[data-active] { background: rgba(255,255,255,0.1); }
${PAGE_CSS}
${name === "frame-hostile" ? ":root{--text-000:0 0% 95%;--text-400:0 0% 60%;--accent-100:20 60% 60%;--bg-100:240 10% 14%;--border-200:0 0% 50%}\n" + THEME_CSS +
    "\nfooter,article{content-visibility:hidden} header,section,h1,h2,h3,h4,nav,main,aside{display:none} details,summary,p{position:absolute;visibility:hidden}" : ""}
</style></head>
<body>
${fixture}
<pre id="cdb-results" hidden></pre>
<script>
window.__fixture = ${JSON.stringify(name)};
window.__niri = ${JSON.stringify(NIRI_TEXTS)};
window.__holdStates = ${JSON.stringify(HOLD_STATES)};
window.__scPageJs = ${JSON.stringify(SC_PAGE_JS).replace(/</g, "\\u003c")};
window.__realCatalog = ${name.indexOf("real") === 0 ? JSON.stringify(realFlagCatalog()).replace(/</g, "\\u003c") : "null"};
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
window.__overlayFail = window.__overlayIdle = false;
window.__themesActive = "mario";
window.__applyCalls = [];
window.__backdrop = "";
window.__backdropCalls = [];
window.__scenes = [
  { id: "honu", displayName: "Honu Lagoon", category: "scenes", blurb: "Sea turtles over a reef." },
  { id: "boy", displayName: "Game Boy", category: "gaming", blurb: "" },
  { id: "arch", displayName: "Arch Linux", category: "linux", blurb: "" }
];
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
  undoManual: "sudo rm -f /etc/udev/rules.d/70-claude-desktop-extra-tpm.rules\\nsudo udevadm control --reload\\nsudo udevadm trigger --action=change --subsystem-match=tpmrm\\nsudo udevadm settle --timeout=10\\nsudo setfacl -b /dev/tpmrm0" };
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
  undoManual: "sudo rm -f /etc/udev/rules.d/70-claude-desktop-extra-kvm.rules /etc/modules-load.d/claude-desktop-extra-vsock.conf\\nsudo udevadm control --reload\\nsudo udevadm trigger --action=change --subsystem-match=misc --sysname-match=kvm --sysname-match=vhost-vsock\\nsudo udevadm settle --timeout=10\\nsudo setfacl -b /dev/kvm /dev/vhost-vsock" };
window.__cusKvmPkDisable = { kind: "pkexec",
  command: "/usr/bin/pkexec /usr/lib/claude-desktop/resources/linux-udev/cdb-kvm-access disable",
  link: "/etc/udev/rules.d/70-claude-desktop-extra-kvm.rules",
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
window.__resetStubs = [stub({ ok: true, entries: [], nothing: true }), stub({ ok: false, cancelled: true })];
window.__chatOn = {}; window.__chatPayloads = []; window.__presets = []; window.__presetReads = 0; window.__chatReads = 0; window.__refreshHeard = 0;
["add", "remove"].forEach(function (m, i) { const real = window[m + "EventListener"]; window[m + "EventListener"] = function (t) { if (t === "cdb-chat-refresh") window.__refreshHeard += i ? -1 : 1; return real.apply(window, arguments); }; });
function chatState(o) { return Promise.resolve(window.__chatLinux ? { ok: false, error: window.__chatLinux } : JSON.parse(JSON.stringify(Object.assign({ ok: true, lockedByJsonc: null }, o)))); }
function chatSet(name, on) { window.__chatPayloads.push([name + "Set", on]); window.__chatOn[name] = on; return chatState(name === "prefsPresets" ? presetState() : { enabled: on }); }
function presetState() { return Object.assign({ enabled: !!window.__chatOn.prefsPresets, presets: window.__presets, leftOut: 0, max: { presets: 50, name: 80, text: 32768 } }, window.__presetExtra || {}); }
window.cdbExtra = {
  frostedReplyFieldRead: function () { return Promise.resolve({ok:true, enabled:!!window.__frostedField}); },
  frostedReplyFieldSet: function (on) { window.__frostedField=on; return Promise.resolve({ok:true}); },
  transparentChatComposerRead: function () { return Promise.resolve({ok:true, enabled:!!window.__transparentReply}); },
  transparentChatComposerSet: function (on) { window.__transparentReply=on; return Promise.resolve({ok:true}); },
  autoReadRead: function () { window.__chatReads++; return chatState({ enabled: !!window.__chatOn.autoRead }); },
  autoReadSet: function (on) { return chatSet("autoRead", on); },
  chatExportRead: function () { window.__chatReads++; return chatState({ enabled: !!window.__chatOn.chatExport }); },
  chatExportSet: function (on) { return chatSet("chatExport", on); },
  prefsPresetsRead: function () { window.__chatReads++; window.__presetReads++; return chatState(presetState()); },
  prefsPresetsSet: function (on) { return chatSet("prefsPresets", on); },
  prefsPresetsSave: function (p) {
    window.__chatPayloads.push(["prefsPresetsSave", p]);
    var list = window.__presets, old = list.find(function (x) { return x.name === p.was; });
    if (window.__presetStale || (p.was && (!old || old.text !== p.wasText))) return chatState(Object.assign(presetState(), { ok: false, changed: true, error: "changed" }));
    if (!p.name) return Promise.resolve({ ok: false, error: "a preset needs a name" });
    if (list.some(function (x) { return x !== old && x.name === p.name; })) return Promise.resolve({ ok: false, error: "this name is used twice" });
    if (old) { old.name = p.name; old.text = p.text; } else list.push({ name: p.name, text: p.text });
    return chatState(presetState());
  },
  prefsPresetsDelete: function (name, text) {
    window.__chatPayloads.push(["prefsPresetsDelete", name, text]);
    if (!window.__presets.some(function (x) { return x.name === name && x.text === text; })) return chatState(Object.assign(presetState(), { ok: false, changed: true, error: "changed" }));
    window.__presets = window.__presets.filter(function (x) { return x.name !== name; });
    if (window.__presetTwin) { window.__presets.unshift(window.__presetTwin); window.__presetTwin = null; }
    return chatState(presetState());
  },
  githubAlertsRead: function () { return Promise.resolve(window.__ghAlertsState || { ok: true, enabled: !!window.__ghAlertsOn, lockedByJsonc: null }); },
  githubAlertsSet: function (on) { window.__ghAlertsCalls = (window.__ghAlertsCalls || []).concat([on]); window.__ghAlertsOn = on; return Promise.resolve({ ok: true, enabled: on }); },
  githubAlertIconsRead: function () { return Promise.resolve(window.__ghIconsState || { ok: true, enabled: !!window.__ghIconsOn, lockedByJsonc: null }); },
  githubAlertIconsSet: function (on) { window.__ghIconsCalls = (window.__ghIconsCalls || []).concat([on]); window.__ghIconsOn = on; return Promise.resolve({ ok: true, enabled: on }); },
  sidebarSessionsRead: function () { return Promise.resolve(window.__sidebarSessionsState || { ok: true, enabled: !!window.__sidebarSessionsOn, lockedByJsonc: null }); },
  sidebarSessionsSet: function (on) { window.__sidebarSessionsCalls = (window.__sidebarSessionsCalls || []).concat([on]); window.__sidebarSessionsOn = on; return Promise.resolve({ ok: true, enabled: on }); },
  modelFavoritesRead: function () { return Promise.resolve(Object.assign({ ok: true, enabled: false, position: "above", mode: "selected", items: [] }, window.__modelFavState)); },
  modelFavoritesSet: function () { if (window.__modelFavOnSet) window.__modelFavOnSet(); return Promise.resolve({ ok: true }); },
  modelFavoritesViewSet: function () { return Promise.resolve({ ok: true }); },
  systemInfoRead: function () { return Promise.resolve(window.__sysInfoState || { ok: true, enabled: !!window.__sysInfoOn, lockedByJsonc: null }); },
  systemInfoSet: function (on) { window.__sysInfoCalls = (window.__sysInfoCalls || []).concat([on]); window.__sysInfoOn = on; return Promise.resolve({ ok: true, enabled: on }); },
  systemInfoUnitRead: function () { return Promise.resolve(window.__sysUnitState || { ok: true, unit: window.__sysUnit || "F", lockedByJsonc: null }); },
  systemInfoUnitSet: function (u) { window.__sysUnitCalls = (window.__sysUnitCalls || []).concat([u]); if (window.__sysUnitFail) return Promise.resolve({ ok: false, error: "disk full" }); window.__sysUnit = u; return Promise.resolve({ ok: true, unit: u }); },
  themesList: function () { return Promise.resolve({ ok: true, entries: window.__themes, active: window.__themesActive,
    configPath: "/home/u/.config/Claude/claude-desktop-extra.jsonc",
    savePath: "/home/u/.config/Claude/claude-desktop-extra.json" }); },
  // The engine answers the bare file name (add_feature_custom_themes.nim).
  themesApply: function (name) {
    window.__applyCalls.push(name);
    return Promise.resolve({ ok: true, saved: "claude-desktop-extra.jsonc" });
  },
  themesBackdrop: function () { return Promise.resolve({ ok: true, backdrop: window.__backdrop, effective: window.__backdrop === "off" ? null : window.__backdrop || null }); },
  themesBackdrops: function () { return Promise.resolve({ ok: true, entries: window.__scenes }); },
  themesSetBackdrop: function (id) { window.__backdropCalls.push(id); window.__backdrop = id; return Promise.resolve({ ok: true, saved: "claude-desktop-extra.jsonc" }); },
  themesOverlay: function () { return Promise.resolve({ ok: true, overlay: window.__overlayIdle ? null : window.__overlay }); },
  themesOverlays: function () { return Promise.resolve({ ok: true, entries: window.__overlays }); },
  themesSetOverlay: function (name) {
    window.__overlayCalls.push(name);
    if (window.__overlayFail) return Promise.resolve({ ok: false, error: "disk full" });
    window.__overlay = name || null;
    return Promise.resolve({ ok: true, overlay: window.__overlay, changed: true,
      saved: "claude-desktop-extra.jsonc" });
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
  trayIconRead: stub({ ok: true, enabled: false, lockedByJsonc: null }),
  trayIconSet: function (on) { return Promise.resolve({ ok: true, enabled: on }); },
  devToolsRead: stub({ ok: true, enabled: false }),
  devToolsSet: function (on) { return Promise.resolve({ ok: true, enabled: on }); },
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
  // Escape stops Computer Use: the one Computer Use row in Community (opt-in).
  cuEscRead: function () { return Promise.resolve(window.__cuEscState || { ok: true, enabled: false, lockedByJsonc: null }); },
  cuEscSet: function (enabled) {
    window.__cuEscCalls = (window.__cuEscCalls || []).concat([enabled]);
    // One stored setting behind both rows (Community and Computer Use).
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
          { id: "voiceMode", slug: "voice-mode", title: "Voice mode in current chat", description: "Starts or ends Voice mode in the chat you have open.", accelerator: "", scope: "app", locked: false, globalStatus: null },
          { id: "newVoiceChat", slug: "new-voice-chat", title: "New voice chat", description: "Opens a new chat and starts Voice mode.", accelerator: "", scope: "app", locked: false, globalStatus: null },
          { id: "readAloud", slug: "read-aloud", title: "Read aloud latest reply", description: "Starts, pauses or resumes reading Claude's newest reply aloud.", accelerator: "", scope: "app", locked: false, globalStatus: null },
          { id: "sendNow", slug: "send-now", title: "Send queued message now", description: "Lets Claude read a waiting message at once instead of after the current turn.", accelerator: "", scope: "app", locked: false, globalStatus: null },
          { id: "cancelQuickWrite", slug: "cancel-quick-write", title: "Cancel Quick write", description: "Stops a running Quick write without typing anything.", note: "sway gives apps no Global keys.", accelerator: "", scope: "global", globalOnly: true, locked: false, globalStatus: null },
          { id: "stopComputerUse", slug: "stop-computer-use", title: "Stop Computer Use", description: "Stops Claude while it uses the computer, like Escape does.", accelerator: "", scope: "global", globalOnly: true, locked: false, globalStatus: null },
          { id: "prevOwnMessage", slug: "prev-own-message", title: "Previous own message", description: "Scrolls the open chat up to the start of the message you sent before the one on screen.", accelerator: "", scope: "app", locked: false, globalStatus: null },
          { id: "nextOwnMessage", slug: "next-own-message", title: "Next own message", description: "Scrolls the open chat down to the start of the next message you sent.", accelerator: "", scope: "app", locked: false, globalStatus: null },
          { id: "exportChat", slug: "export-chat", title: "Export chat", description: "Opens the export dialog for the chat on screen, once Export a chat is on under Community.", accelerator: "", scope: "app", locked: false, globalStatus: null },
          { id: "autoReadAloud", slug: "auto-read-aloud", title: "Read replies aloud on/off", description: "Turns reading every finished reply aloud on or off and shows which it is now.", accelerator: "", scope: "app", locked: false, globalStatus: null }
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
  resetPreview: window.__resetStubs[0],
  resetApply: window.__resetStubs[1],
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
${/windows$/.test(name) ? 'Object.defineProperty(navigator, "platform", { get: function () { return "Win32"; } });' : ""}
</script>
<script>
// Exactly how the main process delivers it: the source as one evaluated string,
// whose value is the status line executeJavaScript() logs.
var __status = eval(${JSON.stringify(name.indexOf("frame") === 0 ? FRAME_KIT(PAGE_JS) : PAGE_JS)});
</script>
<script>
${DRIVER}
(async function () {
  await sleep(250);
  try { await run(); } catch (e) { results.push("FAIL driver threw: " + (e && e.stack || e)); }
  var pre = document.getElementById("cdb-results");
  pre.textContent = "CDB-BEGIN\\n" + results.join("\\n") + "\\nCDB-END\\nCDB-PAYLOADS " +
    JSON.stringify({ providers: window.__cmProviderPayloads || [], models: window.__cmModelPayloads || [], preferRc: window.__cmRcPayloads || [], cuWlr: window.__cuWlrPayloads || [], titles: window.__rowTitles || {}, chat: window.__chatLog || [], actions: window.__scState ? window.__scState.actions.map(function (a) { return [a.id, a.slug, a.title, a.description]; }) : [] });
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
  ["frame", FIXTURE_REAL(true, false)],
  ["frame-windows", FIXTURE_REAL(true, false)],
  ["frame-hostile", FIXTURE_REAL(true, false)],
  ["tabs", FIXTURE_TABS],
  ["late", FIXTURE_REAL(true, false)],
  ["cowork", FIXTURE_REAL(true, false)],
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
    // 120 s: the settings pages' own scenarios are the long ones.
    dump = execFileSync(CHROMIUM, [
      "--headless", "--disable-gpu", "--no-sandbox", "--hide-scrollbars",
      "--window-size=1000,700", "--virtual-time-budget=120000",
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
      process: { platform: "linux", env: {}, pid: process.pid, uptime: () => process.uptime(), getuid: () => process.getuid() },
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
    process: { platform: "linux", env: {}, pid: process.pid, uptime: () => process.uptime() }, console: { log() {}, warn() {}, error() {} }, setTimeout, clearTimeout, Buffer, URL };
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

// The chat rows of issue #351: every call the page made, in its order, through the real
// bridge into js/extra_settings_main.js, with the real chat page kit and the real
// feature modules around it: what is stored and what an open page is told.
{
  const out = [];
  const check = (c, n) => out.push((c ? "PASS " : "FAIL ") + n);
  const calls = (realPayloads && realPayloads.chat) || [];
  const profile = mkdtempSync(join(tmpdir(), "cdb-chat-pipe-"));
  const nodeRequire = createRequire(import.meta.url);
  const handlers = {}, ran = [];
  const wc = { isDestroyed: () => false, mainFrame: { url: "https://claude.ai/new", executeJavaScript: (s) => { ran.push(s); return Promise.resolve("same"); } }, insertCSS: () => Promise.resolve("k"), removeInsertedCSS: () => Promise.resolve() };
  const electron = { app: { getPath: () => profile, on: () => {}, once: () => {}, whenReady: () => Promise.resolve() }, ipcMain: { handle: (ch, fn) => { handlers[ch] = fn; } }, webContents: { getAllWebContents: () => [wc] } };
  const sb = { require: (m) => (m === "electron" ? electron : nodeRequire(m)), process: { platform: "linux", env: {}, pid: process.pid, uptime: () => 1 }, console: { log() {}, warn() {}, error() {} }, setTimeout, clearTimeout, Buffer, URL };
  sb.globalThis = sb;
  sb.__cdbDiag = () => {};
  const ctx = vm.createContext(sb);
  ["sender_guard", "chat_page_kit_main", "auto_read_aloud_main", "chat_export_main", "prefs_presets_main", "extra_settings_main"].forEach((f) => vm.runInContext(readFileSync(join(ROOT, "js", f + ".js"), "utf8"), ctx));
  const ev = { sender: { getURL: () => "https://claude.ai/settings", isDestroyed: () => false }, senderFrame: { parent: null } };
  let bridge = null;
  const bsb = { console, require: () => ({ contextBridge: { exposeInMainWorld: (n, a) => { bridge = a; } },
    ipcRenderer: { invoke: (ch, ...args) => (handlers[ch] ? Promise.resolve(handlers[ch](ev, ...args)) : Promise.resolve({ ok: false, error: "no handler " + ch })) } }) };
  vm.runInNewContext(readFileSync(join(ROOT, "js/extra_settings_bridge.js"), "utf8"), vm.createContext(bsb));
  const file = () => { try { return JSON.parse(readFileSync(join(profile, "claude-desktop-extra.json"), "utf8")); } catch (e) { return {}; } };
  const KEY = { autoReadSet: ["autoReadAloud", "auto-read"], chatExportSet: ["chatExport", "chat-export"], prefsPresetsSet: ["preferencePresets", "prefs-presets"] };
  check(calls.filter((c) => KEY[c[0]]).length === 6 && calls.filter((c) => c[0] === "prefsPresetsSave").length === 6 && calls.filter((c) => c[0] === "prefsPresetsDelete").length === 1, "the page made " + calls.length + " calls");
  const want = [];
  for (const [method, arg, more] of calls) {
    const label = method + " " + JSON.stringify(arg).slice(0, 80);
    if (!bridge || typeof bridge[method] !== "function") { check(false, "the bridge has " + method); continue; }
    ran.length = 0;
    const r = await bridge[method](arg, more);
    if (KEY[method]) {
      const [key, id] = KEY[method], v = file()[key];
      check(r.ok === true && r.enabled === arg && (arg ? (key === "preferencePresets" ? v.enabled === true : v === true) : v === undefined), label + ": stored, off = no key: " + JSON.stringify(v));
      check(ran.length > 0 && ran[ran.length - 1].includes('k.apply("' + id + '", ' + (arg ? "{" : "null")), "  and the open page is told at once");
      continue;
    }
    // The page's own fake refuses the same two: a used name and no name.
    if (method === "prefsPresetsDelete") want.splice(want.findIndex((p) => p.name === arg), 1);
    else if (!arg.name || want.some((p) => p.name === arg.name && p.name !== arg.was)) { check(r.ok === false && /needs a name|used twice/.test(r.error), label + ": refused: " + r.error); continue; }
    else if (arg.was) Object.assign(want.find((p) => p.name === arg.was), { name: arg.name, text: arg.text });
    else want.push({ name: arg.name, text: arg.text });
    check(r.ok === true && JSON.stringify(r.presets) === JSON.stringify(want) && JSON.stringify((file().preferencePresets || {}).presets) === JSON.stringify(want), label + ": stored and answered: " + JSON.stringify(r.presets || r.error).slice(0, 120));
  }
  if (bridge && bridge.prefsPresetsSet) {
    ran.length = 0;
    await bridge.prefsPresetsSet(true);
    const seen = await bridge.prefsPresetsRead();
    check(want.length === 2 && ran.some((s) => /k\.apply\("prefs-presets", \{"rev":[1-9]\d*\}\)/.test(s)) && !ran.some((s) => want.some((p) => s.includes(JSON.stringify(p.text)))), "switched on, the page part gets a number and no text");
    check(seen.ok === true && JSON.stringify(seen.presets) === JSON.stringify(want), "and the bridge its menu asks answers exactly these presets");
  }
  rmSync(profile, { recursive: true, force: true });

  // The fixture's action rows are the module's own.
  const src = readFileSync(join(ROOT, "js/custom_shortcuts_main.js"), "utf8"), acts = (realPayloads && realPayloads.actions) || [];
  const strange = acts.filter((a) => !src.includes('id: "' + a[0] + '",\n      slug: "' + a[1] + '",\n      title: "' + a[2] + '",\n      description: "' + a[3] + '"'));
  check(acts.length === 10 && !strange.length, "the fixture's 10 action rows have the module's names and sentences: " + strange.map((a) => a[0]).join(", "));
  let n = 0;
  for (const line of out) {
    if (line.startsWith("PASS")) { pass++; n++; } else { fail++; console.error("[chat-pipeline] " + line); }
  }
  console.log(`[chat-pipeline] ${n}/${out.length} assertions passed`);
}

// --- the reset registry names the rows the pages really draw ----------------
// The system dialog, the result notice and the restart notice show registry
// labels; a label that is no row title sends the reader looking for nothing.
{
  const sb = { require: (m) => (m === "electron" ? { app: { getPath: () => "/nonexistent", on: () => {}, once: () => {} }, ipcMain: { handle: () => {} } } : createRequire(import.meta.url)(m)),
    process: { platform: "linux", env: {}, pid: process.pid, uptime: () => process.uptime() }, console: { log() {}, warn() {}, error() {} }, setTimeout, clearTimeout, Buffer, URL };
  sb.globalThis = sb;
  sb.__cdbDiag = () => {};
  const ctx = vm.createContext(sb);
  vm.runInContext(readFileSync(join(ROOT, "js/sender_guard.js"), "utf8"), ctx);
  vm.runInContext(readFileSync(join(ROOT, "js/extra_settings_main.js"), "utf8"), ctx);
  // Values with no row of their own name: the cards, the file-only settings, and
  // the rows under Actions and Quick write keys, which one entry stands for.
  const NO_ROW = ["Theme", "Custom CSS", "Watch theme files for changes", "Remembered 'Allow always' approvals", "Your shortcuts", "Quick write keys"];
  const titles = (realPayloads && realPayloads.titles) || {};
  let n = 0;
  const wrong = [];
  for (const kind of ["themes", "features", "cu", "models", "shortcuts"]) {
    for (const e of sb.__cdbExReset.scope(kind, [{ growthbookOverrides: { "2461748452": true, "3676943315": true, "1916550538": true } }, {}])) {
      if (NO_ROW.includes(e.label)) continue;
      n++;
      // "Row: part of it", "Row (older setting)", "Row (flag 123)".
      const row = e.label.replace(/ \((?:flag \d+|older setting)\)$/, "");
      const t = titles[kind] || [];
      if (!t.includes(row) && !t.some((x) => row.startsWith(x + ": "))) wrong.push(kind + ": " + e.label);
    }
  }
  if (n > 40 && !wrong.length) { pass++; console.log(`[reset-registry] ${n} labels are row titles of their page`); }
  else { fail++; console.error(`[reset-registry] FAIL ${n} labels checked, no such row: ${wrong.join(" | ") || "-"}`); }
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
