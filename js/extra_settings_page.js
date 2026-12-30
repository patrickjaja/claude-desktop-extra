/*
 * extra_settings_page.js - the "Extra" area inside the claude.ai Settings modal.
 *
 * Injected with webContents.executeJavaScript() on every http(s) dom-ready by
 * patches/add_feature_extra_settings.nim. The IIFE returns a one-line status
 * string, which the main process logs to logs/claude-patches.log.
 *
 * The Settings modal belongs to the REMOTE claude.ai SPA: we do not control its
 * markup and it can change without a desktop release. The shape this file is
 * fitted to is captured verbatim in baseline/SETTINGS_NAV_CAPTURE.md - READ THAT
 * FIRST when refitting. Its load-bearing facts:
 *
 *   - there is NO per-group wrapper. ONE scroll container holds a group HEADER
 *     div and a group <ul> as plain alternating SIBLINGS, and the last group is
 *     a header followed by a bare <a> with no list at all.
 *   - a row is <li><button><span data-cds="Icon"><span label>. The icon is an
 *     Anthropicons ICON-FONT span whose text is a private-use ligature - not an
 *     <svg>, not an <img>.
 *   - the selected row carries aria-current="page" on the BUTTON, plus a class
 *     swap against its unselected siblings.
 *
 * Four rules follow from that.
 *
 *   1. SEMANTIC ANCHORS ONLY. Never a minified or generated class name. The nav
 *      is located by finding known settings labels ("General", "Account", ...)
 *      inside a [role=dialog] and taking the CONTROL each label sits in; the
 *      insertion point is the group header whose visible text is "Desktop app".
 *      The icon box is found by its data-cds attribute, and the label span by
 *      being the element that is NOT that box.
 *   2. NOTHING IS FABRICATED THAT CAN BE CLONED. Our group header is a clone of
 *      a real header, our list a clone of a real <ul>, our rows clones of a real
 *      row, and the selected look is BORROWED at click time by diffing the real
 *      selected button against its siblings. Font, size, indentation, icon box
 *      and pill all come from upstream classes we never have to name - and they
 *      keep working when upstream restyles them.
 *   3. EVERY FAILURE IS SOFT, AND NEVER PRODUCES INVALID MARKUP. If the dialog
 *      never appears, or the nav cannot be identified, we log at most one line
 *      and do nothing. With no group header to anchor on, our rows are appended
 *      to the last real list behind a divider row - a <li> inside a <ul>, never
 *      a <div>. If the selected-row diff is ambiguous, our own outline marks the
 *      active item rather than a wrong pill. The standalone Ctrl+Shift+T theme
 *      picker window stays the robust fallback.
 *   4. The installer logs one sanitized DOM-shape line (tag names and class
 *      COUNTS) to logs/claude-patches.log: that line, together with the capture
 *      above, is the ground truth to re-fit this file and
 *      scripts/tests/core/test-extra-settings-dom.mjs against when the remote SPA changes.
 *
 * Upstream content is hidden, never removed: the detected content pane keeps its
 * node and only gets display:none while our panel is mounted next to it, and it
 * is restored when the user clicks any upstream nav item. What we hide is the
 * SCROLLING BODY of the content area, so the modal's own header row - which
 * carries the close button - stays visible next to our panel.
 */
(function () {
  "use strict";

  if (window.__cdbExtraInstalled) return "extra-settings: already installed";

  // Not a hostname check on purpose: 3p / gateway deployments serve a different
  // origin through this same preload. The bindings + our bridge ARE the check.
  var api = window.cdbExtra;
  if (!window.claudeAppBindings || !api || typeof api.flagsCatalog !== "function") {
    return "extra-settings: skipped, no claudeAppBindings/cdbExtra in this view";
  }
  window.__cdbExtraInstalled = true;

  // Labels of upstream settings nav items, lowercased. Only used to LOCATE the
  // nav - a stale entry costs nothing, and the nav is accepted only when at
  // least MIN_HITS of them resolve to a control.
  var NAV_LABELS = [
    "general", "account", "profile", "appearance", "capabilities", "connectors",
    "data controls", "privacy", "notifications", "desktop app", "desktop",
    "keyboard shortcuts", "shortcuts", "integrations", "extensions", "billing",
    "subscription", "plan", "security", "usage", "language", "models",
    "experimental", "developer", "about", "sessions", "memory", "projects",
    "spaces", "skills", "plugins", "personalization", "behavior", "beta",
    "cowork"
  ];

  // Texts upstream uses as GROUP headers, lowercased and in priority order. The
  // first one found becomes the INSERTION ANCHOR (our header and list go
  // immediately before it) and the group whose header and list we clone, so
  // "desktop app" first keeps Extra where it has always been: after the group
  // that ends with Cowork.
  var GROUP_LABELS = ["desktop app", "customize", "settings"];

  // Upstream tags most of its own settings rows with a data-testid. Unlike every
  // entry in NAV_LABELS these are BUILD HOOKS, not user-visible text, so they
  // read the same in every interface language - which is what lets us find the
  // nav in a Spanish or Japanese session where hardly any label matches. Two
  // things about them decide how they may be used: the attribute sits on the
  // CELL (the <li>), not on the control inside it, and whole groups carry none
  // at all (the desktop-only group has no test ids on any row). So they LOCATE
  // the nav, and the rows are then enumerated structurally off the container -
  // enumerating by test id would silently drop the untagged groups.
  // Verified against live claude.ai on 2026-09-10; note that the data-privacy
  // entry is the one id that does not end in "-settings".
  var ROW_TESTID_SEL = '[data-testid$="-settings"],[data-testid="data-privacy-controls"]';

  var MIN_HITS = 3;
  var MIN_PANE_AREA = 20000;

  // A nav row is a CONTROL, never a class: upstream uses <button> inside <li>
  // for settings rows and a bare <a> for the organization link.
  var CONTROL_SEL = 'button,a,[role="button"],[role="tab"],[role="menuitem"],[role="option"]';

  // Upstream row icons are Anthropicons ICON-FONT spans - a 1em flex box whose
  // text is a private-use ligature character. This attribute is the only stable
  // handle on them, and it is what tells the icon box apart from the label span.
  var ICON_SEL = '[data-cds="Icon"]';

  // Attributes upstream may use to mark the selected row, in addition to
  // classes. aria-current is the one the capture shows.
  var SEL_ATTRS = ["aria-current", "aria-selected", "data-state", "data-active"];

  // Attributes that belong to the row we cloned, not to us.
  var CLONE_DROP = ["id", "href", "data-testid", "aria-controls", "aria-labelledby", "aria-describedby"];

  var logged = {};
  function diag(key, message) {
    if (logged[key]) return;
    logged[key] = 1;
    try { api.diag(message); } catch (e) {}
  }

  // --- tiny DOM helpers ----------------------------------------------------

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = String(text);
    return n;
  }

  function clear(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  // A page with a filter opens ready to type into it. Deferred, because the
  // input is usually appended before its panel is in the document; skipped when
  // the panel has gone again, or when the user has already put the caret in
  // another field (async pages build their filter late).
  function focusFilter(search) {
    setTimeout(function () {
      if (!search.isConnected || search.offsetParent === null) return;
      var a = document.activeElement;
      // Only a field of our own page: the dialog's Search has the caret whenever a
      // link opens Settings, and that is not the user's choice.
      if (a && a !== search && a.closest(".cdbx-panel") && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return;
      try { search.focus({ preventScroll: true }); } catch (e) {}
    }, 0);
  }

  // A `display: contents` box measures 0x0 but renders its children: upstream's
  // grid dialog (v19.28495.1) wraps the content pane in one, next to the header row.
  function area(node) {
    try {
      var r = node.getBoundingClientRect();
      var a = r.width * r.height;
      if (a > 0) return a;
    } catch (e) {}
    var own = node.offsetWidth * node.offsetHeight;
    if (own > 0) return own;
    var style = null;
    try { style = getComputedStyle(node); } catch (e) {}
    if (!style || style.display !== "contents") return own;
    var sum = 0;
    for (var i = 0; i < node.children.length; i++) sum += area(node.children[i]) || 0;
    return sum;
  }

  // --- nav discovery -------------------------------------------------------

  function isControl(node) {
    if (!node || node.nodeType !== 1) return false;
    if (node.tagName === "BUTTON" || node.tagName === "A") return true;
    var role = node.getAttribute("role");
    return role === "button" || role === "tab" || role === "menuitem" || role === "option";
  }

  function isList(node) {
    return !!node && (node.tagName === "UL" || node.tagName === "OL");
  }

  function isOurs(node) {
    return node.classList.contains("cdbx-item") ||
      node.classList.contains("cdbx-item-btn") ||
      node.classList.contains("cdbx-group") ||
      !!(node.closest && node.closest(".cdbx-item,.cdbx-group"));
  }

  // The smallest element whose whole text is exactly one known nav label.
  function isLabelLeaf(node) {
    var text = (node.textContent || "").trim();
    if (!text || text.length > 28) return false;
    if (NAV_LABELS.indexOf(text.toLowerCase()) < 0) return false;
    return !hasChildWithSameText(node);
  }

  // The control a label sits in - that IS the nav row. A label leaf that
  // resolves to no control is a GROUP HEADER (upstream's headers are plain text
  // divs), so it drops out here and findAnchor picks it up again.
  function controlFor(node, stop) {
    var n = node;
    var depth = 0;
    while (n && n !== stop && depth++ < 8) {
      if (isControl(n)) return n;
      n = n.parentElement;
    }
    return null;
  }

  // The element a list holds. Upstream wraps every settings row in an <li>; the
  // organization link is its own list-less child. Cloning the CELL rather than
  // the control is what lets us append valid <li> children to a cloned <ul>.
  function cellFor(row) {
    var n = row;
    var depth = 0;
    while (n && depth++ < 4) {
      if (n.tagName === "LI") return n;
      if (isList(n)) break;
      n = n.parentElement;
    }
    return row;
  }

  // Locate the nav WITHOUT reading a single word of the interface: the marked
  // cells say which <ul> is a group list, and the parent of the fullest one is
  // the container where headers and lists alternate. Rows are then taken from
  // the container's own structure so that the groups upstream leaves untagged
  // come along with the rest. Returns the same record findNavByLabels does, or
  // null when there are not enough marks to be sure this is the settings nav.
  function findNavByTestId(dialog) {
    var marked = dialog.querySelectorAll(ROW_TESTID_SEL);
    if (marked.length < MIN_HITS) return null;

    var lists = new Map();
    for (var i = 0; i < marked.length; i++) {
      // The mark can sit on the cell itself or on something inside it; the cell
      // is whatever the group list holds directly.
      var cell = marked[i];
      var hops = 0;
      while (cell && !isList(cell.parentElement) && hops++ < 4) cell = cell.parentElement;
      if (!cell || !isList(cell.parentElement) || isOurs(cell)) continue;
      lists.set(cell.parentElement, (lists.get(cell.parentElement) || 0) + 1);
    }
    var primary = null;
    var primaryN = 0;
    lists.forEach(function (n, list) {
      if (n > primaryN) { primaryN = n; primary = list; }
    });
    var container = primary ? primary.parentElement : null;
    if (!container) return null;

    var rows = [];
    var counts = new Map();
    for (var k = 0; k < container.children.length; k++) {
      var kid = container.children[k];
      if (isOurs(kid)) continue;
      if (isList(kid)) {
        var n = 0;
        for (var c = 0; c < kid.children.length; c++) {
          var cell2 = kid.children[c];
          if (isOurs(cell2)) continue;
          var control = isControl(cell2) ? cell2 : cell2.querySelector(CONTROL_SEL);
          if (!control || isOurs(control) || rows.indexOf(control) >= 0) continue;
          rows.push(control);
          n++;
        }
        counts.set(kid, n);
      } else if (isControl(kid) && rows.indexOf(kid) < 0) {
        // The list-less organization link is a direct child of the container.
        rows.push(kid);
      }
    }
    if (rows.length < MIN_HITS) return null;

    var best = null;
    var bestN = 0;
    counts.forEach(function (n, list) {
      if (n > bestN) { bestN = n; best = list; }
    });
    return {
      ok: true, via: "testid", container: container, rows: rows,
      primaryList: best || primary, leaves: rows.length
    };
  }

  // Locate the nav and the ONE container that holds every group: rows are the
  // controls the known labels sit in, and the container is the parent of the
  // biggest row list - which in the capture is exactly the scroll container
  // where group headers and group lists alternate as siblings.
  //
  // Always returns a record. `leaves` is how settings-like the dialog looked at
  // all, which is what tells "this was not the settings modal" (a confirm dialog,
  // a share sheet - stay quiet) apart from "this WAS the settings modal and we
  // failed" (worth one log line).
  function findNavByLabels(dialog) {
    var leaves = [];
    var all = dialog.querySelectorAll("*");
    for (var i = 0; i < all.length; i++) {
      if (isLabelLeaf(all[i])) leaves.push(all[i]);
    }
    if (leaves.length < MIN_HITS) return { ok: false, leaves: leaves.length, rows: 0 };

    var rows = [];
    for (var j = 0; j < leaves.length; j++) {
      var row = controlFor(leaves[j], dialog);
      if (row && !isOurs(row) && rows.indexOf(row) < 0) rows.push(row);
    }
    if (rows.length < MIN_HITS) return { ok: false, leaves: leaves.length, rows: rows.length };

    var lists = new Map();
    var loose = new Map();
    for (var k = 0; k < rows.length; k++) {
      var parent = cellFor(rows[k]).parentElement;
      if (!parent) continue;
      var bag = isList(parent) ? lists : loose;
      bag.set(parent, (bag.get(parent) || 0) + 1);
    }
    var primary = null;
    var primaryN = 0;
    lists.forEach(function (n, list) {
      if (n > primaryN) { primaryN = n; primary = list; }
    });
    var container = primary ? primary.parentElement : null;
    if (!container) {
      var looseN = 0;
      loose.forEach(function (n, parent) {
        if (n > looseN) { looseN = n; container = parent; }
      });
    }
    if (!container) return { ok: false, leaves: leaves.length, rows: rows.length };
    return {
      ok: true, via: "labels", container: container, rows: rows,
      primaryList: primary, leaves: leaves.length
    };
  }

  // The language-independent path first, because it holds in every locale; the
  // label path stays as the answer for a build that carries no test ids, and it
  // is also the only one that can report how settings-like a dialog looked when
  // nothing was found at all.
  function findNav(dialog) {
    var marked = findNavByTestId(dialog);
    if (marked) return marked;
    return findNavByLabels(dialog);
  }

  function containsAny(node, nodes) {
    for (var i = 0; i < nodes.length; i++) {
      if (node === nodes[i] || node.contains(nodes[i])) return true;
    }
    return false;
  }

  // The content pane: walking up from the nav container, the first large sibling
  // subtree that is no part of the nav itself. Found at click time, when layout
  // is settled. `rows` is what keeps a tall SIBLING GROUP of nav rows from being
  // mistaken for the pane - a pane never contains nav rows.
  // Upstream has three layouts (v20.3155.2): a nav column, tabs above the page (a
  // window of about 700 to 760 px) and one page at a time. All three mark the page
  // with this build hook. Without it the pane is the biggest neighbour of the nav.
  var PANE_SEL = '[data-perf-region="settings_panel"]';
  function findPane(dialog, container, rows) {
    // One around the nav is no page: the next one is asked.
    var marked = Array.prototype.filter.call(dialog.querySelectorAll(PANE_SEL), function (m) {
      return !m.contains(container) && !containsAny(m, rows);
    })[0];
    if (marked) return scrollBody(marked) || marked;
    var node = container;
    var depth = 0;
    while (node && node !== dialog && depth++ < 12) {
      var parent = node.parentElement;
      if (!parent) break;
      var best = null;
      var bestArea = 0;
      for (var i = 0; i < parent.children.length; i++) {
        var kid = parent.children[i];
        if (kid === node || kid.contains(container)) continue;
        if (kid.classList.contains("cdbx-panel") || isOurs(kid)) continue;
        if (containsAny(kid, rows)) continue;
        // The nav's own search box is never the page.
        if (kid.querySelector("input[data-settings-search]")) continue;
        var a = area(kid);
        if (a > bestArea) { bestArea = a; best = kid; }
      }
      if (best && bestArea >= MIN_PANE_AREA) {
        var box = boxed(best);
        return scrollBody(box) || box;
      }
      node = parent;
    }
    return null;
  }

  // A pane under `display: contents` wrappers (the v19.28495.1 grid dialog): step
  // down to the biggest child that has a box, so the scroller search starts there.
  function boxed(node) {
    while (node && node.children.length) {
      var style = null;
      try { style = getComputedStyle(node); } catch (e) {}
      if (!style || style.display !== "contents") break;
      var next = null, nextArea = 0;
      for (var i = 0; i < node.children.length; i++) {
        var a = area(node.children[i]) || 0;
        if (a > nextArea) { nextArea = a; next = node.children[i]; }
      }
      if (!next) break;
      node = next;
    }
    return node;
  }

  // Take over the pane's SCROLLING BODY rather than the whole pane: up to v2.9939.4 the
  // pane's first child is the header row that carries the modal's close button, and
  // hiding that would trap the user in the dialog. Anchored on computed overflow,
  // not on a class, and only accepted when that element is most of the pane -
  // otherwise the pane itself is the honest answer.
  //
  // The scroller is not always a child of the pane: in a live v2.9939.4 capture it
  // sits under a `display: contents` wrapper and a flex column. Looking only at
  // the pane's children found nothing there, hid the WHOLE pane and mounted our
  // panel straight on the dialog card - no close button, and on a see-through
  // window (windowTransparency) no background either. So the search goes down one
  // level at a time and the shallowest scroller that is big enough wins; a
  // nested code block or table that scrolls is never reached while a wider
  // scroller sits above it.
  var SCROLL_SEARCH_DEPTH = 4;
  function scrollBody(pane) {
    var total = area(pane);
    if (!total) return null;
    var level = [pane];
    for (var depth = 0; depth < SCROLL_SEARCH_DEPTH && level.length; depth++) {
      var next = [];
      var best = null;
      var bestArea = 0;
      for (var n = 0; n < level.length; n++) {
        var kids = level[n].children;
        for (var i = 0; i < kids.length; i++) {
          var kid = kids[i];
          if (kid.classList.contains("cdbx-panel") || isOurs(kid)) continue;
          next.push(kid);
          var style = null;
          try { style = getComputedStyle(kid); } catch (e) {}
          if (!style) continue;
          if (style.overflowY !== "auto" && style.overflowY !== "scroll") continue;
          var a = area(kid);
          if (a > bestArea) { bestArea = a; best = kid; }
        }
      }
      if (best && bestArea >= total * 0.5) return best;
      level = next;
    }
    return null;
  }

  // The row to clone: an UNSELECTED cell of the group we insert next to, so its
  // classes are the plain ones and its icon box is the one we repaint. Cloning
  // the selected row would leave our items looking permanently active. A row
  // that carries an icon is preferred - it is the shape every upstream row has.
  function pickTemplate(list, rows, selected) {
    var cells = [];
    if (list) {
      for (var i = 0; i < list.children.length; i++) {
        var kid = list.children[i];
        if (isOurs(kid)) continue;
        if (isControl(kid) || kid.querySelector(CONTROL_SEL)) cells.push(kid);
      }
    }
    if (!cells.length) {
      for (var j = 0; j < rows.length; j++) {
        var cell = cellFor(rows[j]);
        if (cells.indexOf(cell) < 0) cells.push(cell);
      }
    }
    var plain = null;
    for (var k = cells.length - 1; k >= 0; k--) {
      var candidate = cells[k];
      var control = controlIn(candidate);
      if (!control || control === selected) continue;
      if (isMarkedSelected(control) || isMarkedSelected(candidate)) continue;
      if (control.querySelector(ICON_SEL) || control.querySelector("svg")) return candidate;
      if (!plain) plain = candidate;
    }
    return plain || cells[cells.length - 1] || null;
  }

  // The clickable element of a cell (the cell itself for a list-less row).
  function controlIn(cell) {
    if (isControl(cell)) return cell;
    return cell.querySelector(CONTROL_SEL);
  }

  // The most common control tag among the nav rows. Diffing the selected look
  // only against rows of that tag keeps a differently shaped link (the
  // organization row in the capture) from passing for a second "deviating" row
  // and making the diff ambiguous.
  function majorTag(rows) {
    var counts = {};
    var best = null;
    var bestN = 0;
    for (var i = 0; i < rows.length; i++) {
      var tag = rows[i].tagName;
      counts[tag] = (counts[tag] || 0) + 1;
      if (counts[tag] > bestN) { bestN = counts[tag]; best = tag; }
    }
    return best;
  }

  // Every upstream nav control inside the container, optionally of one tag only.
  function selectionRows(container, tag) {
    var out = [];
    var all = container.querySelectorAll(CONTROL_SEL);
    for (var i = 0; i < all.length; i++) {
      var node = all[i];
      if (isOurs(node)) continue;
      if (tag && node.tagName !== tag) continue;
      out.push(node);
    }
    return out;
  }

  function isMarkedSelected(node) {
    return SEL_ATTRS.some(function (name) { return selValue(node, name) !== null; });
  }
  // The value an attribute marks the row with, or null. The tab layout's
  // data-active has no value: it is there or not.
  function selValue(node, name) {
    var v = node.getAttribute(name);
    if (v === null || v === "false" || v === "inactive" || (v === "" && name !== "data-active")) return null;
    return v;
  }

  function classesOf(node) {
    return Array.prototype.slice.call(node.classList);
  }

  // A clone must carry none of the identity or state of the row it came from:
  // its id and test id would be duplicates, its selection attribute would make
  // our row look active before it is.
  function stripState(root) {
    var nodes = [root].concat(Array.prototype.slice.call(root.querySelectorAll("*")));
    for (var i = 0; i < nodes.length; i++) {
      for (var j = 0; j < CLONE_DROP.length; j++) nodes[i].removeAttribute(CLONE_DROP[j]);
      for (var k = 0; k < SEL_ATTRS.length; k++) nodes[i].removeAttribute(SEL_ATTRS[k]);
    }
  }

  // --- icons ---------------------------------------------------------------

  var SVG_NS = "http://www.w3.org/2000/svg";
  var STROKE = {
    fill: "none", stroke: "currentColor", "stroke-width": "1.7",
    "stroke-linecap": "round", "stroke-linejoin": "round"
  };
  var SOLID = { fill: "currentColor", stroke: "none" };

  // Our own glyphs in a 24x24 box, built from primitives rather than one hand
  // written path: every shape carries its own paint attributes, so they render
  // whether the cloned <svg> was fill-based or stroke-based (attributes on a
  // child win over presentation attributes inherited from the svg element).
  var ICON_THEMES = [
    ["rect", { x: "3.2", y: "3.2", width: "7.6", height: "7.6", rx: "2" }, STROKE],
    ["rect", { x: "13.2", y: "3.2", width: "7.6", height: "7.6", rx: "2" }, SOLID],
    ["rect", { x: "3.2", y: "13.2", width: "7.6", height: "7.6", rx: "2" }, SOLID],
    ["rect", { x: "13.2", y: "13.2", width: "7.6", height: "7.6", rx: "2" }, STROKE]
  ];
  var ICON_FEATURES = [
    ["line", { x1: "3.2", y1: "8", x2: "20.8", y2: "8" }, STROKE],
    ["line", { x1: "3.2", y1: "16", x2: "20.8", y2: "16" }, STROKE],
    ["circle", { cx: "15.5", cy: "8", r: "2.6" }, SOLID],
    ["circle", { cx: "8.5", cy: "16", r: "2.6" }, SOLID]
  ];
  // A flag on its pole: Anthropic's own rollout flags, as opposed to the
  // features this package adds next to them.
  var ICON_FLAGS = [
    ["line", { x1: "5.6", y1: "2.8", x2: "5.6", y2: "21.2" }, STROKE],
    ["path", { d: "M5.6 4.4h12.6l-2.9 4.1 2.9 4.1H5.6z" }, SOLID],
    ["line", { x1: "3.2", y1: "21.2", x2: "9.4", y2: "21.2" }, STROKE]
  ];
  // Two stacked backends with a live indicator each: the deployment the app talks
  // to, personal or your own.
  var ICON_DEPLOY = [
    ["rect", { x: "3.2", y: "3.6", width: "17.6", height: "7", rx: "2" }, STROKE],
    ["rect", { x: "3.2", y: "13.4", width: "17.6", height: "7", rx: "2" }, STROKE],
    ["circle", { cx: "7.2", cy: "7.1", r: "1.5" }, SOLID],
    ["circle", { cx: "7.2", cy: "16.9", r: "1.5" }, SOLID]
  ];

  // A model picker with one extra row appended: three rows in a list, the
  // last one marked - the custom model next to Anthropic's own.
  var ICON_MODELS = [
    ["rect", { x: "3.2", y: "3.4", width: "17.6", height: "4.6", rx: "1.6" }, STROKE],
    ["rect", { x: "3.2", y: "9.7", width: "17.6", height: "4.6", rx: "1.6" }, STROKE],
    ["rect", { x: "3.2", y: "16", width: "17.6", height: "4.6", rx: "1.6" }, STROKE],
    ["circle", { cx: "17.4", cy: "18.3", r: "1.5" }, SOLID]
  ];

  // A closed box, its lid filled: Cowork's VM.
  var ICON_COWORK = [
    ["path", { d: "M12 2.8l8 4.5v9.4l-8 4.5-8-4.5V7.3z" }, STROKE],
    ["path", { d: "M12 2.8l8 4.5-8 4.5-8-4.5z" }, SOLID],
    ["line", { x1: "12", y1: "11.8", x2: "12", y2: "21.2" }, STROKE]
  ];

  // A screen with the pointer on it: Claude driving this desktop.
  var ICON_CU = [
    ["rect", { x: "2.8", y: "3.4", width: "18.4", height: "12.8", rx: "2" }, STROKE],
    ["line", { x1: "12", y1: "16.2", x2: "12", y2: "20.4" }, STROKE],
    ["line", { x1: "8.4", y1: "20.4", x2: "15.6", y2: "20.4" }, STROKE],
    ["path", { d: "M9.4 6.4l6.4 2.5-2.7 1.1-1.1 2.7z" }, SOLID]
  ];

  // A keyboard with keys highlighted: custom keyboard shortcuts.
  var ICON_SHORTCUTS = [
    ["rect", { x: "2.4", y: "5.2", width: "19.2", height: "13.6", rx: "2.4" }, STROKE],
    ["line", { x1: "6", y1: "9.4", x2: "8", y2: "9.4" }, STROKE],
    ["line", { x1: "11", y1: "9.4", x2: "13", y2: "9.4" }, STROKE],
    ["line", { x1: "16", y1: "9.4", x2: "18", y2: "9.4" }, STROKE],
    ["line", { x1: "6", y1: "12.8", x2: "8.5", y2: "12.8" }, STROKE],
    ["line", { x1: "11.5", y1: "12.8", x2: "18", y2: "12.8" }, STROKE],
    ["line", { x1: "7.5", y1: "15.8", x2: "16.5", y2: "15.8" }, STROKE]
  ];

  // The rows of our nav group, in render order. Everything that builds, binds or
  // dispatches them iterates THIS list, so a new panel is one entry plus one
  // render function.
  var NAV_ITEMS = [
    { kind: "themes", label: "Themes", icon: ICON_THEMES },
    // Short labels: upstream's nav column is narrow and truncates anything
    // longer, so a tooltip says more. The panel's h1 is this label.
    { kind: "features", label: "Community", icon: ICON_FEATURES, tooltip: "Community: extra features from this package" },
    // Cowork and Computer Use are upstream's features, not community add-ons:
    // each gets its own entry, with its Linux status and (Computer Use) our
    // switches. Deep links and tests name the kinds. The Cowork label must never
    // be exactly upstream's own "Cowork" (NAV_LABELS), and it is not.
    { kind: "cowork", label: "Cowork (Linux)", icon: ICON_COWORK, tooltip: "Cowork on Linux" },
    { kind: "cu", label: "Computer Use", icon: ICON_CU, tooltip: "Computer Use on Linux" },
    { kind: "models", label: "Models", icon: ICON_MODELS, tooltip: "Models from other providers" },
    { kind: "shortcuts", label: "Custom Shortcuts", icon: ICON_SHORTCUTS },
    { kind: "flags", label: "Anthropic", icon: ICON_FLAGS, tooltip: "Anthropic's own feature flags" },
    { kind: "deploy", label: "Deployment", icon: ICON_DEPLOY }
  ];
  // On Windows (a downstream Windows build of this patch set) only custom
  // models is carried: the other panels drive Linux-only patches or Linux
  // paths (/etc/claude-desktop) that do not exist there. Cowork (Linux) and
  // Computer Use are among them: every cdb-cu-status / cdb-cubg / cdb-cu-ax /
  // cdb-cu-ask channel answers "Linux only" on win32, so both would hold nothing.
  var WINDOWS_NAV = { models: true };
  var ON_WINDOWS = /^Win/.test((typeof navigator !== "undefined" && navigator.platform) || "");
  if (ON_WINDOWS) {
    NAV_ITEMS = NAV_ITEMS.filter(function (it) { return WINDOWS_NAV[it.kind] === true; });
  }

  function applyAttrs(node, map) {
    Object.keys(map).forEach(function (k) { node.setAttribute(k, map[k]); });
  }

  function shapeNode(spec) {
    var node = document.createElementNS(SVG_NS, spec[0]);
    applyAttrs(node, spec[1]);
    applyAttrs(node, spec[2]);
    return node;
  }

  // Our glyph, sized in the box upstream gave the row: 1em square inside the
  // icon font's own 1em flex box, so it comes out at the row's font-size (20px
  // in the capture) and in the row's color, exactly like the ligature character
  // it replaces.
  function iconSvg(shapes) {
    var svg = document.createElementNS(SVG_NS, "svg");
    applyAttrs(svg, {
      width: "1em", height: "1em", viewBox: "0 0 24 24",
      fill: "currentColor", "aria-hidden": "true", focusable: "false"
    });
    for (var i = 0; i < shapes.length; i++) svg.appendChild(shapeNode(shapes[i]));
    return svg;
  }

  // Upstream's icon box is kept and only its CONTENT becomes ours: the box holds
  // the font-size, the color class and the flex centering we want to inherit,
  // and its text is a ligature character that must go or it renders next to our
  // glyph.
  function paintIconBox(box, shapes) {
    clear(box);
    box.appendChild(iconSvg(shapes));
  }

  // Should upstream ever go back to a real <svg> icon, repaint it in place: the
  // element itself is left alone (its class and its rendered size are upstream's,
  // and that is the whole point), only its children are replaced. viewBox is the
  // one exception - our coordinates are 24x24, so a different box has to be
  // corrected or the glyph is cropped.
  function paintSvgIcon(svg, shapes) {
    clear(svg);
    if ((svg.getAttribute("viewBox") || "") !== "0 0 24 24") {
      svg.setAttribute("viewBox", "0 0 24 24");
    }
    for (var i = 0; i < shapes.length; i++) svg.appendChild(shapeNode(shapes[i]));
  }

  // --- item cloning --------------------------------------------------------

  // Reuse a real nav row so our items inherit upstream styling without ever
  // naming one of its classes. cloneNode does not copy React's per-node props,
  // so the clone carries no upstream behavior - which is exactly what we want,
  // our own listener is attached afterwards.
  //
  // Returns both halves of the row: the CELL is what a list holds, the CONTROL
  // is what gets clicked and what carries the selected look.
  function makeItem(template, text, shapes) {
    var cell = template.cloneNode(true);
    stripState(cell);
    cell.classList.add("cdbx-item");

    var control = controlIn(cell) || cell;
    control.classList.add("cdbx-item-btn");

    // The icon: upstream's font box if there is one, else a real svg, else
    // nothing but a logged line - a row without a glyph still works.
    var keep = control.querySelector(ICON_SEL);
    if (keep) {
      paintIconBox(keep, shapes);
    } else {
      keep = control.querySelector("svg");
      if (keep) paintSvgIcon(keep, shapes);
    }
    if (!keep) {
      diag("no-icon", "[ExtraSettings] the upstream nav row carries no " + ICON_SEL +
        " icon box and no <svg> - Extra items render without a glyph");
    }
    // A trailing chevron, a second glyph or a bitmap belongs to the row we
    // copied, not to ours, and none of them can be repainted: they go.
    var extra = control.querySelectorAll(ICON_SEL + ",img,picture,svg");
    for (var i = 0; i < extra.length; i++) {
      if (keep && (extra[i] === keep || keep.contains(extra[i]))) continue;
      extra[i].remove();
    }

    setLabel(control, text, keep);
    if (control.tagName !== "BUTTON") {
      // A cloned <a> has had its href stripped, so it is neither focusable nor
      // keyboard-activatable on its own.
      control.setAttribute("role", "button");
      control.setAttribute("tabindex", "0");
    } else if (control.getAttribute("tabindex") === "-1") {
      // Upstream's tabs share one tab stop and move with the arrows, which do not
      // know ours.
      control.setAttribute("tabindex", "0");
    }
    return { cell: cell, control: control };
  }

  // One clone per NAV_ITEMS entry, each carrying the kind that picks its panel.
  function makeItems(template) {
    return NAV_ITEMS.map(function (spec) {
      var item = makeItem(template, spec.label, spec.icon);
      // Only the rows whose label had to be shortened carry one: a tooltip that
      // repeats the label it is on is noise.
      if (spec.tooltip) item.control.setAttribute("title", spec.tooltip);
      item.kind = spec.kind;
      return item;
    });
  }

  // The label element, found SEMANTICALLY: the element inside the row that is
  // not the icon box and does not contain it. Writing into the "first text node"
  // instead lands the word INSIDE the icon-font span, where it renders through
  // the Anthropicons stack while the real label span stays empty - the exact bug
  // this file was refitted for (see baseline/SETTINGS_NAV_CAPTURE.md).
  function labelSlot(control, icon) {
    var best = null;
    var bestScore = 0;
    var all = control.querySelectorAll("*");
    for (var i = 0; i < all.length; i++) {
      var node = all[i];
      if (node.namespaceURI === SVG_NS) continue;
      if (icon && (node === icon || icon.contains(node) || node.contains(icon))) continue;
      if (node.matches(ICON_SEL)) continue;
      if (node.querySelector(ICON_SEL + ",svg,img,picture")) continue;
      // A leaf that already held text is the label; the class hints only break
      // ties, so upstream renaming them costs nothing.
      var score = 1;
      if (!node.children.length) score += 4;
      if ((node.textContent || "").trim()) score += 2;
      if (/(^|\s)(truncate|flex-1|min-w-0)(\s|$)/.test(node.getAttribute("class") || "")) score += 3;
      if (score > bestScore) { bestScore = score; best = node; }
    }
    return best;
  }

  // Our label replaces the cloned one; every other text the row carried (a
  // badge, a description we have no text for) is blanked rather than left to
  // claim it came from us.
  function setLabel(control, text, icon) {
    var slot = labelSlot(control, icon);
    var walker = document.createTreeWalker(control, NodeFilter.SHOW_TEXT, null);
    var texts = [];
    while (walker.nextNode()) texts.push(walker.currentNode);
    for (var i = 0; i < texts.length; i++) {
      if (icon && icon.contains(texts[i])) continue;
      texts[i].nodeValue = "";
    }
    if (slot) {
      slot.textContent = text;
      return true;
    }
    control.appendChild(document.createTextNode(text));
    return false;
  }

  // --- group building ------------------------------------------------------

  // A group header is a DIRECT CHILD of the scroll container that carries a
  // short piece of text and no nav row at all - upstream has no per-group
  // wrapper, so headers and lists are plain alternating siblings and a header is
  // recognisable by what it does NOT contain.
  function isGroupHeader(kid) {
    if (!kid || kid.nodeType !== 1) return false;
    if (isList(kid) || isControl(kid) || isOurs(kid)) return false;
    if (kid.querySelector(CONTROL_SEL)) return false;
    var text = (kid.textContent || "").trim();
    return !!text && text.length <= 40;
  }

  // The insertion anchor: the header our own header and list go immediately in
  // front of, and the header we clone. Three tiers, weakest assumption last.
  //
  // The label tier is first because it is exact - it names the group we want
  // rather than deducing it - and it keeps working if upstream ever drops its
  // test ids. It only works in English, so the two structural tiers behind it
  // carry every other locale. Their `label` is a TOKEN, never the header's own
  // text: that text is translated page content and must not reach a log line.
  function findAnchor(container) {
    var kids = container.children;
    var i;

    // Tier 1 - a group header we know by name.
    for (var g = 0; g < GROUP_LABELS.length; g++) {
      for (i = 0; i < kids.length; i++) {
        if (!isGroupHeader(kids[i])) continue;
        if ((kids[i].textContent || "").trim().toLowerCase() !== GROUP_LABELS[g]) continue;
        return { header: kids[i], label: GROUP_LABELS[g], tier: "label" };
      }
    }

    // Tier 2 - the header that follows the first marked group. On the desktop
    // build that is the desktop-only group's header, i.e. the very same place
    // tier 1 puts us, in any language.
    var marked = container.querySelector(ROW_TESTID_SEL);
    if (marked) {
      var kid = marked;
      var depth = 0;
      while (kid && kid.parentElement !== container && depth++ < 8) kid = kid.parentElement;
      if (kid && kid.parentElement === container && isList(kid) &&
          isGroupHeader(kid.nextElementSibling)) {
        return { header: kid.nextElementSibling, label: "#structure", tier: "structure" };
      }
    }

    // Tier 3 - the last header that is actually followed by a list. Skipping the
    // headers with no list of their own is what keeps us out of the organization
    // section, whose header is followed by a bare link.
    var last = null;
    for (i = 0; i < kids.length; i++) {
      if (!isGroupHeader(kids[i])) continue;
      var next = kids[i].nextElementSibling;
      if (!isList(next) || isOurs(next)) continue;
      last = kids[i];
    }
    if (last) return { header: last, label: "#last-group", tier: "last-group" };

    return null;
  }

  function hasChildWithSameText(node) {
    var text = (node.textContent || "").trim();
    for (var i = 0; i < node.children.length; i++) {
      if ((node.children[i].textContent || "").trim() === text) return true;
    }
    return false;
  }

  // Where the header's text lives: the header element itself, or the innermost
  // descendant that carries all of it. Putting our word there keeps whatever
  // classes upstream gave that element.
  function textSlot(header) {
    var text = (header.textContent || "").trim();
    var node = header;
    var depth = 0;
    while (depth++ < 4) {
      var hit = null;
      for (var i = 0; i < node.children.length; i++) {
        if ((node.children[i].textContent || "").trim() === text) { hit = node.children[i]; break; }
      }
      if (!hit) break;
      node = hit;
    }
    return node;
  }

  // Our group is TWO SIBLINGS, mirroring upstream: a clone of a real group header
  // (only its text becomes "Extra", on an inner span so our rainbow gradient does
  // not disturb upstream's own size and spacing) and a clone of a real group list
  // holding our two cloned rows. The list is cloned SHALLOW: it keeps every class
  // and no upstream row comes along.
  function buildGroup(anchor, list, template) {
    var header = anchor.header.cloneNode(true);
    stripState(header);
    var slot = textSlot(header);
    clear(slot);
    if (slot !== header) {
      var walker = document.createTreeWalker(header, NodeFilter.SHOW_TEXT, null);
      var texts = [];
      while (walker.nextNode()) texts.push(walker.currentNode);
      for (var t = 0; t < texts.length; t++) texts[t].nodeValue = "";
    }
    slot.appendChild(el("span", "cdbx-navgroup", "Extra"));
    header.classList.add("cdbx-group", "cdbx-navhdr");

    var ourList = list.cloneNode(false);
    stripState(ourList);
    ourList.classList.add("cdbx-group", "cdbx-navlist");

    var items = makeItems(template);
    for (var i = 0; i < items.length; i++) ourList.appendChild(items[i].cell);

    return {
      header: header, list: ourList, items: items,
      label: anchor.label, fallback: false
    };
  }

  function lastList(container) {
    var found = null;
    for (var i = 0; i < container.children.length; i++) {
      var kid = container.children[i];
      if (isList(kid) && !isOurs(kid)) found = kid;
    }
    return found;
  }

  // Fallback rendering: no group header to anchor on, so the frame is ours -
  // cdbx-navgroup-fb carries the size and spacing upstream would have given it.
  // The rows are still real clones, and whatever the host turns out to be we
  // append a VALID child to it: an <li> divider inside a list, a <div> only
  // inside a non-list. A <div> in a <ul> is what the previous fallback produced,
  // and it is what made the injection misrender.
  function fabricateGroup(container, list, template) {
    var items = makeItems(template);
    var host = list && template.tagName === "LI" ? list : container;
    var header = document.createElement(isList(host) ? "li" : "div");
    header.className = "cdbx-group cdbx-navgroup-fb";
    header.appendChild(el("span", "cdbx-navgroup", "Extra"));
    host.appendChild(header);
    for (var i = 0; i < items.length; i++) host.appendChild(items[i].cell);
    return {
      header: header, list: null, items: items,
      label: "", fallback: true, host: host
    };
  }

  // --- selection state -----------------------------------------------------

  // Upstream marks the selected row with extra classes and/or an attribute - in
  // the capture, aria-current="page" on the BUTTON plus a swap of colour classes.
  // The difference is discovered at runtime by comparing every row against the
  // class shape most of them share, so our item can borrow the real pill instead
  // of an imitation of it. Returns the node plus the exact two-way diff.
  function findSelected(rows) {
    var counts = {};
    var base = null;
    var bestN = 0;
    var candidates = [];
    for (var i = 0; i < rows.length; i++) {
      if (isOurs(rows[i])) continue;
      candidates.push(rows[i]);
      var key = classesOf(rows[i]).sort().join(" ");
      counts[key] = (counts[key] || 0) + 1;
      if (counts[key] > bestN) { bestN = counts[key]; base = key; }
    }
    if (base === null || candidates.length < 2) return null;
    var baseClasses = base ? base.split(" ") : [];

    var attrHit = null;
    var odd = [];
    for (var j = 0; j < candidates.length; j++) {
      var row = candidates[j];
      var mine = classesOf(row);
      var add = mine.filter(function (c) { return baseClasses.indexOf(c) < 0; });
      var drop = baseClasses.filter(function (c) { return mine.indexOf(c) < 0; });
      var attrs = [];
      for (var a = 0; a < SEL_ATTRS.length; a++) {
        var v = selValue(row, SEL_ATTRS[a]);
        if (v !== null) attrs.push({ name: SEL_ATTRS[a], value: v });
      }
      var hit = { node: row, add: add, drop: drop, attrs: attrs };
      if (attrs.length && !attrHit) attrHit = hit;
      if (add.length || drop.length) odd.push(hit);
    }
    // An attribute is unambiguous. A class diff is only trusted when EXACTLY one
    // row deviates from the shared shape: with several deviating rows the diff
    // could just as well be a badge, and borrowing it would be a wrong pill.
    if (attrHit) return attrHit;
    return odd.length === 1 ? odd[0] : null;
  }

  // --- one-time DOM shape diagnostic ---------------------------------------

  // Tag names and class COUNTS only, never a class name and never page text:
  // ground truth for the next refit when the remote SPA changes shape. Compare it
  // against baseline/SETTINGS_NAV_CAPTURE.md, which is the shape this file fits.
  function shapeOf(node, depth) {
    if (!node || node.nodeType !== 1) return "?";
    var tag = (node.namespaceURI === SVG_NS ? node.nodeName : node.tagName).toLowerCase();
    var out = tag + "." + node.classList.length;
    if (depth > 0 && node.children.length) {
      var parts = [];
      var n = Math.min(node.children.length, 4);
      for (var i = 0; i < n; i++) parts.push(shapeOf(node.children[i], depth - 1));
      if (node.children.length > n) parts.push("+" + (node.children.length - n));
      out += "(" + parts.join(",") + ")";
    }
    return out;
  }

  // --- toast ---------------------------------------------------------------

  var toastNode = null;
  var toastTimer = null;
  function toast(message, bad) {
    if (!toastNode) {
      toastNode = el("div", "cdbx-toast");
      document.body.appendChild(toastNode);
    }
    // Read out: at once for a problem, when the reader is idle otherwise.
    toastNode.setAttribute("role", bad ? "alert" : "status");
    toastNode.setAttribute("aria-live", bad ? "assertive" : "polite");
    toastNode.textContent = message;
    // It sits outside the panel: give it the dialog's colors, or the page's.
    paintSurface(toastNode, mounted && mounted.panel && mounted.panel.isConnected ? mounted.panel : document.body);
    toastNode.className = "cdbx-toast cdbx-toast-on" + (bad ? " cdbx-toast-bad" : "");
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      toastNode.className = "cdbx-toast";
    }, bad ? 6000 : 2600);
  }

  function failed(result) {
    return !result || result.ok !== true;
  }

  // --- the modal's own surface color ---------------------------------------
  //
  // Everything else in this panel inherits (text from the modal, surfaces mixed
  // out of currentColor), but a <select> cannot: Chromium paints its DROPDOWN
  // POPUP with the select's own background-color and color, and a popup is not
  // composited over the page. With the translucent background the rest of the
  // panel uses, the popup came out white with our inherited white text on it.
  //
  // So resolve the real surface once per mount and hand it to the stylesheet:
  // the first ancestor with an opaque background is the modal's own layer, and
  // the panel's computed color is the ink. color-scheme then tells Chromium how
  // to paint the popup's own chrome (and the scrollbars, and the number-input
  // spinners) instead of assuming a white page.

  function rgbParts(color) {
    var m = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+))?/i.exec(color || "");
    if (!m) return null;
    return {
      r: parseFloat(m[1]), g: parseFloat(m[2]), b: parseFloat(m[3]),
      a: m[4] === undefined ? 1 : parseFloat(m[4])
    };
  }

  // Rec. 601 is plenty for a light/dark decision and needs no gamma work.
  function isDark(color) {
    var p = rgbParts(color);
    if (!p) return true;
    return (p.r * 0.299 + p.g * 0.587 + p.b * 0.114) < 128;
  }

  // from: where to look for the surface, when that is not around the element itself.
  function paintSurface(panel, from) {
    var node = from || panel;
    var surface = "";
    var depth = 0;
    while (node && depth++ < 14) {
      var bg = "";
      try { bg = getComputedStyle(node).backgroundColor; } catch (e) {}
      var p = rgbParts(bg);
      // A nearly-transparent layer is not the surface the popup would sit on.
      if (p && p.a >= 0.95) { surface = "rgb(" + p.r + "," + p.g + "," + p.b + ")"; break; }
      node = node.parentElement;
    }
    var ink = "";
    try { ink = getComputedStyle(from || panel).color; } catch (e2) {}
    if (surface) panel.style.setProperty("--cdbx-surface", surface);
    else panel.style.removeProperty("--cdbx-surface");
    if (ink) panel.style.setProperty("--cdbx-ink", ink);
    // With no opaque ancestor to measure, the ink still says which side we are on.
    panel.style.colorScheme = isDark(surface || (ink && !isDark(ink) ? "rgb(0,0,0)" : "rgb(255,255,255)"))
      ? "dark" : "light";
  }

  // Again after a theme change from this panel, once the new sheet is painted.
  function repaint(panel) {
    requestAnimationFrame(function () {
      requestAnimationFrame(function () { if (panel.isConnected) paintSurface(panel); });
    });
  }

  // The look also changes from outside this page: the Ctrl+Shift+T gallery, a theme
  // file on disk, light and dark. No event says so, but the theme's variables change,
  // and an element whose colors come from them then runs its transition. Longer than
  // the dialog's own color transition, so the surface is final when it ends.
  function themeWatch(panel) {
    var w = panel.appendChild(el("div", "cdbx-themewatch"));
    w.setAttribute("aria-hidden", "true");
    w.addEventListener("transitionend", function () { if (panel.isConnected) paintSurface(panel); });
  }

  // --- file links ----------------------------------------------------------
  // The page passes a LOCATION NAME, never a path - the main side owns the
  // mapping, so nothing here can ask the desktop to open something else.

  // Which of the two config files a path is, so the link opens the file the row
  // NAMES. Hardcoding the location name next to a path that is computed elsewhere
  // is how a link ends up pointing at the wrong file.
  function cfgLocation(path) {
    return /\.jsonc$/.test(path || "") ? "config-jsonc" : "config-json";
  }

  // Opens the location `name`, or shows it in the file manager (how: "folder").
  // `shown` is what a message calls it.
  function revealFile(button, name, how, shown) {
    if (!api || typeof api.reveal !== "function") {
      toast("This build's preload cannot open files - copy the path instead.", true);
      return;
    }
    button.disabled = true;
    api.reveal(name, how).then(function (res) {
      button.disabled = false;
      if (failed(res)) { toast("Could not open " + shown + ": " + reason(res), true); return; }
      if (res.mode === "folder" && how !== "folder") {
        toast("That file does not exist yet - opened " + res.opened + " instead");
      }
    }, function (err) {
      button.disabled = false;
      toast("Could not open " + shown + ": " + (err && err.message ? err.message : String(err)), true);
    });
  }

  function reason(result) {
    if (!result) return "no response from the main process";
    return result.error || "unknown error";
  }

  // --- THE PAGE FRAME ------------------------------------------------------
  // Every Extra page has the same parts in the same order: header (the nav label,
  // actions at the right), one sentence with "About this page", search, notices,
  // collapsible sections of rows, footer. The header does not scroll: the panel is
  // a column and only .cdbx-scroll moves. That needs no background of its own, so
  // it holds on a translucent window and across a live theme change.
  //
  //   var page = framePage(panel, { kind, lead, about, target });
  //   var sec = page.section({ id, title });
  //   sec.toggle(spec) | sec.row(spec) | sec.item(node, words) | sec.sub(title)
  //   page.footer({ ... });
  //
  // Nothing in here assumes Linux: the Models page also runs on Windows.
  var framed = null;       // the frame page on show, or null
  var leaving = null;      // what the page on show has to undo when it goes, or null
  function leavePage() { var undo = leaving; leaving = null; if (undo) undo(); }
  var frameCarry = null;   // a notice for the page drawn next (after a reset)
  var frameFolds = null;   // row key -> true: Details to open on the page drawn next
  var resetPending = false;
  var sectionOpen = {};    // kind -> section id -> open; for this run of the page
  var restartOwed = {};    // setting -> true: saved, but the running app has the old value

  function button(text, cls, fn) {
    var b = el("button", cls || "cdbx-btn", text);
    b.type = "button";
    if (fn) b.addEventListener("click", function (ev) { fn(b, ev); });
    return b;
  }
  function errText(err) { return (err && err.message) ? err.message : String(err); }
  function plain(text) { return String(text).toLowerCase().replace(/\s+/g, " "); }

  // For a small destructive action: the first click arms, the second one runs.
  // `armed`: the text while armed, or a function that answers it. The button has
  // .disarm() for a page that has another reason to call it off.
  function confirmButton(text, armed, fn, cls) {
    var timer = null;
    var b = button(text, cls || "cdbx-clear", function () {
      if (timer) { b.disarm(); fn(b); return; }
      b.classList.add("cdbx-armed");
      b.textContent = typeof armed === "function" ? armed() : armed;
      timer = setTimeout(b.disarm, 6000);
    });
    b.disarm = function () {
      if (timer) clearTimeout(timer);
      timer = null;
      b.classList.remove("cdbx-armed");
      b.textContent = text;
    };
    return b;
  }

  // options: [{ value, text, group? }]; one with a group sits in that <optgroup>.
  function selectBox(label, options, value, fn) {
    var s = el("select", "cdbx-select"), groups = {};
    s.setAttribute("aria-label", label);
    options.forEach(function (o) {
      var opt = el("option", null, o.text), at = s;
      opt.value = o.value;
      if (o.group) {
        if (!groups[o.group]) {
          groups[o.group] = s.appendChild(el("optgroup"));
          groups[o.group].label = o.group;
        }
        at = groups[o.group];
      }
      at.appendChild(opt);
    });
    s.value = value;
    if (fn) s.addEventListener("change", function () { fn(s.value, s); });
    return s;
  }

  // Details content. A block is a paragraph (string), a DOM node, or one of
  // { h } small heading, { cmd, name } command with Copy, { li: [] } list,
  // { dl: [[term, text]], mono } pairs, { href, text } web link,
  // { button, run } button. `links` as in setLinkedText, for the strings.
  function fillBlocks(body, blocks, links) {
    (blocks || []).forEach(function (b) {
      if (b === null || b === undefined || b === "") return;
      if (typeof b === "string") setLinkedText(body.appendChild(el("p")), b, links);
      else if (b.nodeType) body.appendChild(b);
      else if (b.h) body.appendChild(el("h4", null, b.h));
      else if (b.cmd) body.appendChild(codeBlock(b.cmd, b.name));
      else if (b.button) body.appendChild(button(b.button, "cdbx-clear", b.run));
      else if (b.href) {
        var a = el("a", "cdbx-link", b.text || b.href);
        a.href = b.href;
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        body.appendChild(el("p")).appendChild(a);
      } else if (b.li) {
        var ul = body.appendChild(el("ul"));
        b.li.forEach(function (t) { setLinkedText(ul.appendChild(el("li")), t, links); });
      } else if (b.dl) {
        var dl = body.appendChild(el("dl", b.mono ? "cdbx-mono" : null));
        b.dl.forEach(function (p) {
          dl.appendChild(el("dt", null, p[0]));
          dl.appendChild(el("dd", null, p[1]));
        });
      }
    });
    return body;
  }
  // A <details> with its own label, for anything that is not a row.
  function foldBox(label, blocks, links) {
    var d = el("details", "cdbx-fold");
    d.appendChild(el("summary", null, label));
    d.appendChild(fillBlocks(el("div", "cdbx-foldbody"), blocks, links));
    return d;
  }

  function framePage(panel, spec) {
    leavePage();
    // The control that had the focus goes with the old page. Losing it makes the
    // dialog take the focus for itself, after ours: hold it on the panel meanwhile.
    if (panel.contains(document.activeElement)) {
      panel.tabIndex = -1;
      panel.focus({ preventScroll: true });
    }
    clear(panel);
    paintSurface(panel);
    themeWatch(panel);
    panel.classList.add("cdbx-frame");
    var nav = navItemOf(spec.kind);
    // title: a page below the nav item's own names itself.
    var label = spec.title || (nav ? nav.label : spec.kind);
    var page = { kind: spec.kind, label: label, panel: panel, rows: [], sections: [], goal: spec.target || null, folds: frameFolds || {} };
    frameFolds = null;
    framed = page;
    page.live = function () { return framed === page && panel.isConnected; };

    // 1. header
    var head = panel.appendChild(el("div", "cdbx-head"));
    var h1 = head.appendChild(el("h1", "cdbx-h1", label));
    h1.tabIndex = -1;
    if (spec.badge) h1.appendChild(experimentalBadge(spec.badge));
    var acts = head.appendChild(el("div", "cdbx-head-act"));
    page.action = function (text, fn, title) {
      var b = button(text, "cdbx-btn", fn);
      if (title) b.title = title;
      acts.insertBefore(b, restart);
      return b;
    };
    var restart = null;
    if (api && typeof api.appRelaunch === "function") {
      restart = acts.appendChild(restartButton());
      restart.classList.add("cdbx-btn-main");
      restart.hidden = true;
    }

    // 2. one sentence, and the rest behind "About this page"
    var scroll = panel.appendChild(el("div", "cdbx-scroll"));
    // A key held down on a switch counts once: it keeps the focus while it saves,
    // so each repeat after that would flip it again.
    scroll.addEventListener("keydown", function (ev) {
      if (ev.repeat && (ev.key === "Enter" || ev.key === " ") && ev.target.closest('[role="switch"]')) ev.preventDefault();
    });
    var lead = scroll.appendChild(el("p", "cdbx-lead"));
    setLinkedText(lead, spec.lead || "", spec.links);
    if (spec.about && spec.about.length) {
      scroll.appendChild(foldBox("About this page", spec.about, spec.links)).classList.add("cdbx-about");
    }

    // 3. search
    var search = null, live = el("div", "cdbx-vh");
    live.setAttribute("role", "status");
    if (spec.search !== false) {
      search = scroll.appendChild(el("input", "cdbx-search"));
      search.type = "search";
      search.placeholder = "Search " + label;
      search.setAttribute("aria-label", "Search " + label);
      if (spec.target && spec.target.filter) search.value = String(spec.target.filter);
      search.addEventListener("input", function () { page.sync(); });
      scroll.appendChild(live);
    }
    page.search = search;

    // 4. notices: one per key, a later one with the same key replaces it.
    // { title, text, tone: "info" (default) | "warn", items: [], blocks: [] };
    // null takes it away.
    var notices = scroll.appendChild(el("div", "cdbx-notices")), byKey = {};
    notices.setAttribute("aria-live", "polite");
    page.notice = function (key, n) {
      if (byKey[key]) byKey[key].remove();
      delete byKey[key];
      if (!n) return null;
      var box = el("div", "cdbx-notice" + (n.tone === "warn" ? "" : " cdbx-info"));
      box.setAttribute("data-cdbx-notice", key);
      box.appendChild(el("div", "cdbx-notice-title", n.title));
      if (n.text) {
        box.appendChild(document.createTextNode(" "));
        setLinkedText(box.appendChild(el("div", "cdbx-notice-body")), n.text, n.links);
      }
      if (n.items && n.items.length) {
        var ul = box.appendChild(el("ul", "cdbx-notice-list"));
        n.items.forEach(function (t) { ul.appendChild(el("li", null, t)); });
      }
      if (n.blocks) fillBlocks(box, n.blocks, n.links);
      byKey[key] = box;
      // The restart notice stays the last one.
      notices.insertBefore(box, key === "restart" ? null : byKey.restart || null);
      return box;
    };
    page.drawRestart = function () {
      // Two flags of one row are one thing to the reader.
      var names = [];
      Object.keys(restartOwed).forEach(function (k) {
        var name = k.replace(/ \(flag \d+\)$/, "");
        if (names.indexOf(name) < 0) names.push(name);
      });
      if (restart) restart.hidden = !names.length;
      page.notice("restart", names.length ? { title: "Restart Claude to apply your change", text: names.join(", ") } : null);
    };

    // 5. sections
    var body = scroll.appendChild(el("div", "cdbx-body"));
    page.body = body;
    var empty = scroll.appendChild(el("div", "cdbx-empty cdbx-nohit"));
    empty.hidden = true;
    page.section = function (o) { return frameSection(page, o); };
    // One line instead of content: while reading, or when reading failed.
    var line = null;
    page.wait = function (text, bad) {
      if (line) line.remove();
      line = text ? body.appendChild(el("div", bad ? "cdbx-error" : "cdbx-empty", text)) : null;
      return line;
    };

    page.sync = function () { syncSearch(page, live, empty); reachGoal(page); };
    var due = false;
    page.touch = function () {
      if (due) return;
      due = true;
      Promise.resolve().then(function () { due = false; if (page.live()) page.sync(); });
    };
    page.goTo = function (target) { page.goal = target || null; page.touch(); };
    // From scratch; keepFolds: rows whose Details are open come back open.
    // A late answer must not draw this page over the one that is open now.
    page.redraw = function (keepFolds) {
      if (framed !== page || !dialogOpen()) return;
      frameFolds = keepFolds ? openFolds() : null;
      if (paneLost()) openAt(page.kind);
      else (PANELS[page.kind] || renderThemes)(panel);
    };
    function openFolds() {
      var open = {};
      page.rows.forEach(function (r) { if (r.fold && r.fold.open && !r.auto) open[r.key] = true; });
      return open;
    }
    // Runs `draw`, which replaces rows or sections in place, and puts back what the
    // user had: open Details, and the focus on the same control of the same row.
    // Rows are told apart by their key (spec.key, else the title).
    page.keep = function (draw) {
      var open = openFolds(), at = document.activeElement, spot = null;
      var FOCUS = "summary,button,select,input,textarea,a,[tabindex]";
      page.rows.forEach(function (r) {
        if (r.node.contains(at)) spot = { key: r.key, n: Array.prototype.indexOf.call(r.node.querySelectorAll(FOCUS), at) };
      });
      draw();
      page.rows.forEach(function (r) { if (r.fold && open[r.key]) r.fold.open = true; });
      if (!spot || (at.isConnected && document.activeElement === at)) return;
      var row = page.rows.filter(function (r) { return r.key === spot.key && !r.gone; })[0];
      if (!row) return;
      var all = row.node.querySelectorAll(FOCUS), to = all[spot.n];
      if (!to || to.disabled) to = row.first();
      if (to) to.focus({ preventScroll: true });
    };

    // 6. footer
    page.footer = function (cfg) { return frameFooter(page, scroll, cfg || {}); };

    page.drawRestart();
    var said = null;
    if (frameCarry) {
      said = page.notice("reset", frameCarry);
      frameCarry = null;
      said.tabIndex = -1;
    }
    if (said) said.focus({ preventScroll: true });
    else if (search && !(page.goal && (page.goal.rowTitle || page.goal.rowKey || page.goal.section))) focusFilter(search);
    page.touch();
    return page;
  }

  // A setting whose saved value the running app does not use yet. Shown on every
  // frame page until the restart, or until the value is back.
  function oweRestart(name, owed) {
    if (!!restartOwed[name] === !!owed) return;
    if (owed) restartOwed[name] = true;
    else delete restartOwed[name];
    if (framed) framed.drawRestart();
  }

  // { id, title, open: true, count: true, action: node, before: section }
  // id: the data-cdbx-section value a deep link names; it also keys the remembered
  // open state. count: false for a section whose number says nothing.
  function frameSection(page, o) {
    var id = o.id || o.title;
    var known = (sectionOpen[page.kind] || (sectionOpen[page.kind] = {}))[id];
    var node = el("details", "cdbx-sect");
    node.setAttribute("data-cdbx-section", id);
    node.open = known === undefined ? o.open !== false : known;
    var head = node.appendChild(el("summary", "cdbx-sec-h"));
    var name = head.appendChild(el("span", "cdbx-sec-t", o.title));
    name.setAttribute("role", "heading");
    name.setAttribute("aria-level", "2");
    var badge = o.count === false ? null : head.appendChild(el("span", "cdbx-sec-n", "0"));
    if (o.action) {
      var act = head.appendChild(el("span", "cdbx-sec-act"));
      act.appendChild(o.action);
      // A click on the control must not fold the section.
      act.addEventListener("click", function (ev) { ev.preventDefault(); });
    }
    head.addEventListener("click", function (ev) {
      if (ev.target.closest(".cdbx-sec-act") || sec.was !== null) return;
      sectionOpen[page.kind][id] = !node.open;
    });
    var body = node.appendChild(el("div", "cdbx-list"));
    page.body.insertBefore(node, o.before ? o.before.node : null);

    var sub = null;
    var sec = {
      frame: page, id: id, node: node, body: body, badge: badge, was: null, items: [], cards: [], total: null, off: false,
      // A page that builds its content itself (a long catalogue) sets
      // match(words, inAll): draw what matches - words is [] without a search -
      // and answer how many. inAll(text) says whether `text` has every word.
      // `total` is then the number the badge shows without a search.
      match: null,
      // host: an element of the section the row goes into, instead of its end.
      row: function (spec, host) {
        var row = frameRow(sec, spec, host);
        row.sub = sub;
        page.rows.push(row);
        page.touch();
        return row;
      },
      // For match(): a row the search does not know, so the page draws and drops it.
      looseRow: function (spec, host) { return frameRow(sec, spec, host); },
      // A framed group of rows, e.g. a provider and its models. It goes while a
      // search has none of its rows. .row(spec, host): host inside the card.
      card: function (cls) {
        var card = { node: body.appendChild(el("div", "cdbx-group-card" + (cls ? " " + cls : ""))) };
        card.row = function (spec, host) {
          var row = sec.row(spec, host || card.node);
          row.card = card;
          return row;
        };
        sec.cards.push(card);
        return card;
      },
      toggle: function (spec) { return frameToggle(sec, spec); },
      // Anything else the search shows or hides as a whole, e.g. a card. `words`
      // is what it is found by (its own text when left out); `host` the element it
      // goes into; `count: false` keeps it out of the section's number.
      item: function (n, words, host, count) {
        (host || body).appendChild(n);
        sec.items.push({ node: n, words: words === undefined ? null : words, count: count !== false });
        page.touch();
        return n;
      },
      sub: function (title) {
        sub = body.appendChild(el("h3", "cdbx-subh", title));
        return sub;
      },
      open: function () { node.open = true; },
      // Open, or open again once the search is over.
      isOpen: function () { return sec.was !== null ? sec.was : node.open; },
      // A section with nothing to say. Also from inside match().
      show: function (on) {
        if (sec.off === !on) return;
        sec.off = !on;
        page.touch();
      },
      remove: function () {
        node.remove();
        page.sections.splice(page.sections.indexOf(sec), 1);
        page.rows = page.rows.filter(function (r) { return r.section !== sec; });
      }
    };
    page.sections.push(sec);
    page.touch();
    return sec;
  }

  // "Set in your overrides file", with a link that opens it (file: a location of
  // api.reveal). row.lock() shows it for a whole row.
  function lockLine(file) {
    var line = el("div", "cdbx-one cdbx-lock", "Set in your overrides file. ");
    line.appendChild(button("Open the file", "cdbx-link", function (b) {
      revealFile(b, file || "config-jsonc", "open", "claude-desktop-extra.jsonc");
    }));
    return line;
  }

  // One row: title, state or pill, tags; one sentence; a caution when somebody
  // needs it BEFORE they switch; the rest in Details; the control at the right.
  // { title, sentence, caution, tags: [], badge, pill: [kind, word], state,
  //   details: [blocks], links, keywords, code, indent, key }
  // key: what tells the row apart when its title does not (page.keep, a deep link).
  function frameRow(sec, spec, host) {
    var node = (host || sec.body).appendChild(el("div", "cdbx-row" + (spec.indent ? " cdbx-indent" : "")));
    var main = node.appendChild(el("div", "cdbx-row-main"));
    var aside = node.appendChild(el("div", "cdbx-row-aside"));
    var title = main.appendChild(el("div", "cdbx-title"));
    title.appendChild(el(spec.code ? "code" : "span", "cdbx-title-t", spec.title));
    var pill = title.appendChild(el("span"));
    if (spec.badge) title.appendChild(experimentalBadge(spec.badge));
    (spec.tags || []).forEach(function (t) { title.appendChild(el("span", "cdbx-tag", t)); });
    var state = title.appendChild(el("span", "cdbx-st"));

    var one = el("div", "cdbx-one"), caution = el("div", "cdbx-caution"), more = el("span", "cdbx-more", "Details");
    var fold = null, foldBody = null, lock = null, value = "";
    var key = spec.key || spec.title;
    node.setAttribute("data-cdbx-key", key);

    var row = {
      section: sec, node: node, main: main, aside: aside, title: spec.title, key: key, spec: spec, gone: false, auto: false, sub: null, card: null,
      // What the control holds, for the search only. Never a secret.
      setValue: function (text) { value = text || ""; },
      // Where the focus goes when a link leads here.
      first: function () { return node.querySelector("summary,button:not([disabled]),select:not([disabled]),input:not([disabled]),[tabindex=\"0\"]"); },
      setState: function (text, owed) {
        state.textContent = text || "";
        state.classList.toggle("cdbx-owed", !!owed);
      },
      // kind: ok | action | na | unknown, the word is the page's.
      setPill: function (kind, word) {
        pill.className = kind ? "cdbx-cus-st cdbx-cus-" + kind : "";
        pill.textContent = word || "";
      },
      setSentence: function (text, links) {
        setLinkedText(one, text || "", links || spec.links);
        if (fold) row.placeMore();
      },
      setCaution: function (text) {
        caution.textContent = text || "";
        caution.hidden = !text;
        if (fold) row.placeMore();
      },
      // The sentence IS the summary of the fold: one line, all of it clickable.
      setDetails: function (blocks, links) {
        if (!blocks || !blocks.length) {
          if (fold) {
            main.insertBefore(one, fold);
            main.insertBefore(caution, fold);
            fold.remove();
          }
          fold = foldBody = row.fold = null;
          more.remove();
          return;
        }
        if (!fold) {
          fold = row.fold = el("details", "cdbx-fold cdbx-rowfold");
          main.insertBefore(fold, one.parentNode === main ? one : null);
          var sum = fold.appendChild(el("summary"));
          sum.appendChild(one);
          sum.appendChild(caution);
          foldBody = fold.appendChild(el("div", "cdbx-foldbody"));
        }
        clear(foldBody);
        fillBlocks(foldBody, blocks, links || spec.links);
        row.placeMore();
      },
      placeMore: function () {
        var at = caution.hidden ? one : caution;
        more.remove();
        more.classList.toggle("cdbx-more-alone", !at.textContent);
        at.appendChild(more);
      },
      // The value is in the user's own file, which wins: say so, link the file.
      lock: function (on, file) {
        if (lock) lock.remove();
        lock = null;
        if (on) lock = main.appendChild(lockLine(file));
      },
      control: function (n) { aside.appendChild(n); return n; },
      below: function (n) { main.appendChild(n); return n; },
      // A longer text behind an Edit button: { label, value, placeholder, rows,
      // save, onSave(value, done) }. done() makes Save work again; the answer's
      // say(text) is the line under it ("Saving...", what went wrong).
      editor: function (o) {
        var box = el("div", "cdbx-editor");
        box.hidden = true;
        var wrap = box.appendChild(el("label", null, o.label));
        var area = wrap.appendChild(el(o.rows === 1 ? "input" : "textarea", o.rows === 1 ? "cdbx-input" : "cdbx-area"));
        if (o.rows !== 1) area.rows = o.rows || 4;
        if (o.placeholder) area.placeholder = o.placeholder;
        area.value = o.value || "";
        var save = box.appendChild(button(o.save || "Save", "cdbx-btn", function () {
          save.disabled = true;
          o.onSave(area.value, function () { save.disabled = false; });
        }));
        var edit = row.control(button("Edit", "cdbx-btn", function () {
          box.hidden = !box.hidden;
          edit.textContent = box.hidden ? "Edit" : "Hide";
          edit.setAttribute("aria-expanded", String(!box.hidden));
          if (!box.hidden) area.focus();
        }));
        edit.setAttribute("aria-label", "Edit: " + spec.title);
        edit.setAttribute("aria-expanded", "false");
        var said = box.appendChild(el("p", "cdbx-said"));
        said.setAttribute("role", "status");
        row.below(box);
        return { box: box, input: area, edit: edit, save: save, say: function (text) { said.textContent = text; } };
      },
      // Not for this computer, or nothing to choose from.
      show: function (on) {
        row.gone = !on;
        node.hidden = !on;
        sec.frame.touch();
      },
      flash: function () {
        node.classList.remove("cdbx-flash");
        void node.offsetWidth;
        node.classList.add("cdbx-flash");
        setTimeout(function () { node.classList.remove("cdbx-flash"); }, 1400);
      },
      // What the search reads: always visible text, then the folded one.
      words: function () {
        return [title, one, caution, lock].map(function (n) { return n ? n.textContent : ""; }).join(" ") + " " + (spec.keywords || "") + " " + value;
      },
      deep: function () { return foldBody ? foldBody.textContent : ""; }
    };
    main.appendChild(one);
    main.appendChild(caution);
    row.setPill(spec.pill && spec.pill[0], spec.pill && spec.pill[1]);
    row.setState(spec.state);
    row.setSentence(spec.sentence);
    row.setCaution(spec.caution);
    row.setDetails(spec.details);
    if (row.fold && sec.frame.folds[key]) row.fold.open = true;
    return row;
  }

  // A control whose write runs: it ignores input but is not disabled, that would
  // move the keyboard focus to the page's body.
  function setBusy(node, on) {
    if (on) node.setAttribute("aria-busy", "true");
    else node.removeAttribute("aria-busy");
  }
  function isBusy(node) { return node.getAttribute("aria-busy") === "true"; }

  // A switch row. On top of the row's own fields:
  // { read, write: names of api calls; isOn(res); writeArg(next); toast(next, res);
  //   errorPrefix; ariaLabel;
  //   state(on, res): a short fact shown after On or Off;
  //   restartOwed(on, res): true while the running app uses the other value. The
  //     row then says "after a restart", is named in the restart notice, and has the
  //     "Restart" tag (restartTag: false leaves the tag out);
  //   blockedBy(on, res): why it cannot be used, or "" (see block());
  //   hideIf(res), onGone(): not for this computer, the row goes;
  //   settled(): after every write, a refused one too;
  //   lockName: the file a lock opens, when it is not the .jsonc }
  // Every main-side handler reports a value from the .jsonc as `lockedByJsonc`: it
  // wins the startup merge, so the switch must not pretend it can override it.
  function frameToggle(sec, spec) {
    if (!api || typeof api[spec.read] !== "function" || typeof api[spec.write] !== "function") return;
    var restarts = typeof spec.restartOwed === "function";
    var row = sec.row(Object.assign({}, spec, {
      state: "", tags: (restarts && spec.restartTag !== false ? ["Restart"] : []).concat(spec.tags || [])
    }));
    var toggle = row.control(el("button", "cdbx-switch"));
    toggle.type = "button";
    toggle.setAttribute("role", "switch");
    toggle.setAttribute("aria-checked", "false");
    toggle.setAttribute("aria-label", spec.ariaLabel || spec.title);
    toggle.disabled = true;

    var last = null, held = "", blocked = "";
    var me = {
      spec: spec, row: row, toggle: toggle, onState: null,
      isOn: function () { return toggle.getAttribute("aria-checked") === "true"; },
      // Another setting decides right now: say which, and block the switch.
      hold: function (text) { held = text || ""; draw(); },
      // It cannot be used yet: the state stays, the reason is the tooltip.
      block: function (text) { blocked = text || ""; draw(); },
      redraw: draw,
      refresh: read
    };
    function draw() {
      if (failed(last)) return;
      var on = me.isOn(), word = on ? "On" : "Off";
      var owed = restarts && !!spec.restartOwed(on, last);
      var fact = typeof spec.state === "function" ? spec.state(on, last) : "";
      row.setState(held || (owed ? word + " after a restart" : word + (fact ? " - " + fact : "")), owed && !held);
      if (restarts) oweRestart(spec.title, owed);
      var why = held || (typeof spec.blockedBy === "function" && spec.blockedBy(on, last)) || blocked;
      toggle.disabled = !!why || !!last.lockedByJsonc;
      toggle.title = why || (last.lockedByJsonc ? "Set in your overrides file" : "");
      if (typeof me.onState === "function") me.onState(on, last);
    }
    function read() {
      return api[spec.read]().then(function (res) {
        if (typeof spec.hideIf === "function" && spec.hideIf(res)) {
          row.show(false);
          if (typeof spec.onGone === "function") spec.onGone();
          return;
        }
        if (failed(res)) { row.setState("Unavailable: " + reason(res)); return; }
        last = res;
        toggle.setAttribute("aria-checked", spec.isOn(res) ? "true" : "false");
        row.lock(!!res.lockedByJsonc, spec.lockName);
        draw();
      }, function (err) { row.setState("Unavailable: " + errText(err)); });
    }
    toggle.addEventListener("click", function () {
      if (isBusy(toggle)) return;
      var next = !me.isOn();
      setBusy(toggle, true);
      function settle(problem) {
        setBusy(toggle, false);
        draw();
        if (typeof spec.settled === "function") spec.settled();
        if (problem) toast(spec.errorPrefix + problem, true);
      }
      api[spec.write](spec.writeArg(next)).then(function (r) {
        if (failed(r)) { settle(reason(r)); return; }
        toggle.setAttribute("aria-checked", next ? "true" : "false");
        settle("");
        toast(spec.toast(next, r));
      }, function (err) { settle(errText(err)); });
    });
    read();
    return me;
  }

  // --- the frame's search ---------------------------------------------------
  // Every word has to be there: in the visible text of a row, or in its Details,
  // which then open. The state a fold or a section had before the search comes
  // back with the empty box.
  function syncSearch(page, live, empty) {
    var query = page.search ? page.search.value.trim() : "";
    var words = plain(query).split(" ").filter(Boolean), on = words.length > 0, shown = 0;
    function inAll(text) {
      var t = plain(text);
      return words.every(function (w) { return t.indexOf(w) >= 0; });
    }
    page.rows.forEach(function (r) {
      var seen = !r.gone && (!on || inAll(r.words()));
      var deep = !r.gone && !seen && inAll(r.words() + " " + r.deep());
      r.hit = seen || deep;
      r.node.hidden = !r.hit;
      if (!r.fold) return;
      if (deep) {
        if (!r.fold.open) r.auto = true;
        r.fold.open = true;
      } else if (r.auto) {
        r.fold.open = false;
        r.auto = false;
      }
    });
    page.sections.forEach(function (s) {
      // `hits` counts what the section has to show, `counted` what its number says.
      var all = 0, hits = 0, counted = 0;
      page.rows.forEach(function (r) {
        if (r.section !== s) return;
        if (!r.gone) all++;
        if (r.hit) { hits++; counted++; }
      });
      s.items.forEach(function (i) {
        var hit = !on || inAll(i.words === null ? i.node.textContent : i.words);
        i.node.hidden = !hit;
        if (hit) hits++;
        if (!i.count) return;
        all++;
        if (hit) counted++;
      });
      if (typeof s.match === "function") {
        var more = s.match(words, inAll) || 0;
        hits += more;
        counted += more;
      }
      if (s.total !== null) all = s.total;
      Array.prototype.forEach.call(s.body.querySelectorAll(".cdbx-subh"), function (h) {
        h.hidden = !page.rows.some(function (r) { return r.sub === h && r.hit; });
      });
      if (on && s.was === null) s.was = s.node.open;
      s.cards.forEach(function (c) {
        var mine = page.rows.filter(function (r) { return r.card === c; });
        c.node.hidden = mine.length > 0 && !mine.some(function (r) { return r.hit; });
      });
      // Without a search a section goes only when all its rows are gone.
      var held = page.rows.some(function (r) { return r.section === s; }) || s.items.length > 0;
      s.node.hidden = s.off || (on ? !hits : held && !hits);
      if (on) s.node.open = hits > 0;
      else if (s.was !== null) { s.node.open = s.was; s.was = null; }
      if (s.badge) s.badge.textContent = on ? counted + " of " + all : String(all);
      shown += hits;
    });
    empty.hidden = !on || shown > 0;
    empty.textContent = empty.hidden ? "" : "Nothing on this page matches \"" + query + "\".";
    live.textContent = on ? shown + (shown === 1 ? " result" : " results") : "";
    markWords(page, words);
  }
  // The hits, marked with the CSS highlight API: it leaves the DOM alone.
  function markWords(page, words) {
    if (!window.CSS || !CSS.highlights || typeof Highlight !== "function") return;
    CSS.highlights.delete("cdbx-find");
    var marks = [], find = words.filter(function (w) { return w.length > 1; });
    if (!find.length) return;
    var walk = document.createTreeWalker(page.body, NodeFilter.SHOW_TEXT);
    while (walk.nextNode() && marks.length < 2000) {
      var t = walk.currentNode, low = t.data.toLowerCase();
      if (low.length !== t.data.length || t.parentElement.closest("[hidden],select,textarea,button.cdbx-btn")) continue;
      find.forEach(function (w) {
        for (var i = low.indexOf(w); i >= 0; i = low.indexOf(w, i + w.length)) {
          var r = document.createRange();
          r.setStart(t, i);
          r.setEnd(t, i + w.length);
          marks.push(r);
        }
      });
    }
    var h = new Highlight();
    marks.forEach(function (r) { h.add(r); });
    CSS.highlights.set("cdbx-find", h);
  }

  // A deep link: { rowTitle }, { rowKey } or { section }. Kept until its row or section is
  // there, because most rows arrive with a read.
  function reachGoal(page) {
    var goal = page.goal, want;
    if (!goal || !(goal.rowTitle || goal.rowKey || goal.section)) return;
    if (goal.rowTitle || goal.rowKey) {
      want = plain(goal.rowTitle || "").trim();
      var row = goal.rowKey ? page.rows.filter(function (r) { return !r.gone && r.key === goal.rowKey; })[0] : page.rows.filter(function (r) { return !r.gone && plain(r.title) === want; })[0] ||
        page.rows.filter(function (r) { return !r.gone && plain(r.title).indexOf(want) === 0; })[0];
      if (!row) return;
      page.goal = null;
      row.section.open();
      if (row.fold) row.fold.open = true;
      row.node.scrollIntoView({ block: "center" });
      row.flash();
      var to = row.first();
      if (to) to.focus({ preventScroll: true });
      return;
    }
    var sec = page.sections.filter(function (s) { return s.id === goal.section && !s.node.hidden; })[0];
    if (!sec) return;
    page.goal = null;
    sec.open();
    sec.node.scrollIntoView({ block: "start" });
    sec.node.firstElementChild.focus({ preventScroll: true });
  }

  // --- the frame's footer ---------------------------------------------------
  // {
  //   saved: "config-json"  where this page's clicks go; footer.setSaved(name or
  //                         file name) moves it. When that is the overrides file
  //                         there is one line, not two for the same file.
  //   files: [{ label, name, path, dir }]   more lines; name is a location of
  //          api.reveal, path what is shown ("<userData>/..." allowed)
  //   own: true             only `files`: the page writes none of our two files
  //   nothing: "sentence"   the page stores nothing: no lines, no reset button
  //   note: "sentence"      under the lines, instead of the usual one
  //   reset: false          no "Reset this page" (`note` says what to use)
  // }
  function frameFooter(page, host, cfg) {
    var foot = host.appendChild(el("div", "cdbx-foot"));
    var lines = foot.appendChild(el("div", "cdbx-files")), note = foot.appendChild(el("p"));
    var paths = null, saved = cfg.saved || "config-json";

    function line(label, path, name, dir) {
      var row = lines.appendChild(el("div", "cdbx-file"));
      row.appendChild(el("span", "cdbx-file-l", label));
      row.appendChild(el("code", null, path));
      var short = path.replace(/[\/\\]+$/, "").replace(/^.*[\/\\]/, "");
      // A folder has one way to be opened.
      (dir ? [["Open", "open"]] : [["Open", "open"], ["Folder", "folder"]]).forEach(function (k) {
        var b = row.appendChild(button(k[0], "cdbx-pathbtn", function () { revealFile(b, name, k[1], short); }));
        b.setAttribute("aria-label", (k[1] === "open" ? "Open " : "Show in folder: ") + short);
      });
    }
    function draw() {
      clear(lines);
      if (cfg.nothing) { note.textContent = cfg.nothing; return; }
      var one = saved === "config-jsonc";
      if (paths && !cfg.own) {
        line("Saved by this page", one ? paths.jsonc : paths.json, saved);
        if (!one) line("Your own overrides", paths.jsonc, "config-jsonc");
      }
      var ud = (paths && paths.userData) || "", sep = ud.indexOf("\\") >= 0 ? "\\" : "/";
      (cfg.files || []).forEach(function (f) {
        if (f.path.indexOf("<userData>") === 0 && !ud) return;
        line(f.label, f.path.replace("<userData>/", ud + sep), f.name, f.dir);
      });
      note.textContent = (typeof cfg.note === "function" ? cfg.note(one) : cfg.note) || (cfg.own ? "" :
        one ? "Your own overrides are in the same file." :
          "A value in your own overrides wins and locks the control on this page.");
    }
    draw();
    if (!cfg.nothing && api && typeof api.paths === "function") {
      api.paths().then(function (res) {
        if (failed(res) || !res.paths) return;
        paths = res.paths;
        draw();
      }, function () {});
    }

    var act = foot.appendChild(el("div", "cdbx-footact")), buttons = [];
    var said = el("span", "cdbx-foot-say");
    said.setAttribute("role", "status");
    if (api && typeof api.resetPreview === "function" && typeof api.resetApply === "function") {
      if (!cfg.nothing && !cfg.own && cfg.reset !== false) {
        buttons.push(act.appendChild(button("Reset this page", "cdbx-btn", function () { runReset(page, page.kind); })));
      }
      act.appendChild(said);
      buttons.push(act.appendChild(button("Reset all Extra settings", "cdbx-quiet", function () { runReset(page, "all"); })));
    }
    page.say = function (text) { said.textContent = text; };
    page.syncReset = function () { buttons.forEach(function (b) { b.disabled = resetPending; }); };
    page.syncReset();
    return {
      node: foot,
      setSaved: function (name) {
        var to = /\.?jsonc$/.test(name || "") ? "config-jsonc" : "config-json";
        if (to === saved) return;
        saved = to;
        draw();
      }
    };
  }

  // --- reset ----------------------------------------------------------------
  // The main process previews, asks in a system dialog and writes; this page
  // starts it and says what came of it. Cancelled there: nothing happened, and
  // nothing is said.
  function runReset(page, kind) {
    if (resetPending) return;
    var from = document.activeElement;
    resetPending = true;
    page.say("");
    page.notice("reset", null);
    page.syncReset();

    function over() {
      resetPending = false;
      if (framed) framed.syncReset && framed.syncReset();
    }
    function refused(title, text) {
      over();
      if (!page.live()) { toast(title + " " + text, true); return; }
      var n = page.notice("reset", { tone: "warn", title: title, text: text });
      n.tabIndex = -1;
      n.scrollIntoView({ block: "nearest" });
      n.focus({ preventScroll: true });
    }
    function broke(r) {
      refused("Could not reset.", reason(r) + (r && r.backupDir ? " A copy of your old settings is in " + r.backupDir + "." : ""));
    }

    // Through a promise first: a bridge call that throws is a failed reset too.
    Promise.resolve().then(function () { return api.resetPreview(kind); }).then(function (p) {
      if (failed(p)) { broke(p); return null; }
      // Also when leftover default values are stored: no system dialog for nothing.
      if (p.nothing) {
        over();
        page.say("Nothing to reset.");
        if (page.live() && from && from.isConnected) from.focus({ preventScroll: true });
        return null;
      }
      return Promise.resolve(api.resetApply(kind, p.token)).then(function (r) {
        if (r && r.ok === true) { over(); resetDone(r); return; }
        if (r && r.cancelled) {
          over();
          if (page.live() && from && from.isConnected) from.focus({ preventScroll: true });
          return;
        }
        if (r && r.changed) refused("Nothing was reset.", reason(r) + " Press the reset button to see it.");
        else if (r && r.busy) refused("Nothing was reset.", reason(r));
        else broke(r);
      });
    }).then(null, function (err) { broke({ error: errText(err) }); });
  }
  function resetDone(r) {
    var rest = [], bad = [];
    (r.results || []).forEach(function (x) {
      // Only what has a restart left is owed; a value that is back owes nothing.
      if (x.state === "done" || x.state === "restart") oweRestart(x.label, x.state === "restart");
      if (x.state === "done") rest.push(x.label + ": back to default.");
      else if (x.state === "restart") rest.push(x.label + ": back to default after a restart.");
      else if (x.state === "waiting") bad.push(x.label + ": " + (x.reason || "waiting"));
      else bad.push(x.label + " could not be reset: " + (x.reason || "unknown error"));
    });
    var title = r.failed ? "Some values could not be reset." : r.pending ? "Not everything is reset yet." : "Reset.";
    var copy = r.backupDir ? "A copy of your old settings is in " + r.backupDir + "." : "";
    var now = framed && framed.live() ? framed : null;
    if (!now) { toast(title + (copy ? " " + copy : "") + (bad.length ? "\n" + bad.join("\n") : ""), bad.length > 0); return; }
    frameCarry = {
      tone: r.failed ? "warn" : "info", title: title, text: copy, items: bad,
      blocks: rest.length ? [foldBox("What was reset (" + rest.length + ")", [{ li: rest }])] : null
    };
    now.redraw();
    repaint(now.panel);
  }

  // --- themes panel --------------------------------------------------------

  // Sections in render order. A section with no themes is omitted entirely.
  // "gaming" is keyed on the entry's category rather than its source, the
  // built-in and community palettes share one "Common" section (the distinction
  // is a packaging detail, not something to pick a theme by), and "other" exists
  // so a source tier we do not know yet is still shown instead of dropped.
  var THEME_SECTIONS = [
    { key: "custom", label: "Your themes" },
    { key: "linux", label: "Linux" },
    { key: "scenes", label: "Scenes" },
    { key: "gaming", label: "Gaming" },
    { key: "common", label: "Common" },
    { key: "other", label: "More" }
  ];

  // Category wins over source, so linux/scenes/gaming palettes stay
  // in their sections wherever they came from. An entry with no category (or
  // from a registry that does not report one yet) falls back to source.
  function themeBucket(entry) {
    var cat = entry.category || "";
    if (cat === "linux") return "linux";
    if (cat === "scenes") return "scenes";
    if (cat === "gaming") return "gaming";
    var source = entry.source || "";
    if (source === "custom") return "custom";
    if (source === "builtin" || source === "community") return "common";
    return "other";
  }

  function themeName(entry) {
    return (entry.displayName || entry.name || "").toLowerCase();
  }

  // Opens one of our own panels in this same dialog, as a click on its nav item
  // does, at `section` when the panel has it (openAt, defined further down with
  // `mounted`; both are live by the time anyone can click).
  function openPanel(kind, section) {
    if (!openAt(kind, section)) diag("openpanel-miss", "[ExtraSettings] no mounted nav item of kind " + kind + " to open");
  }

  // Renders `text` into `node`: plain text, except that each occurrence of a
  // link's text (spec.links: [{ text, kind, section? }]) becomes an inline
  // button that opens that panel, at that section when one is named. A <button>
  // is Tab-focusable and activates on Enter/Space by itself; the handlers keep the click away from the surrounding row.
  function setLinkedText(node, text, links) {
    node.textContent = "";
    if (!links || !links.length) { node.textContent = text; return; }
    var rest = String(text);
    while (rest) {
      var best = null, at = -1;
      for (var i = 0; i < links.length; i++) {
        var k = rest.indexOf(links[i].text);
        if (k >= 0 && (at < 0 || k < at)) { at = k; best = links[i]; }
      }
      if (!best) { node.appendChild(document.createTextNode(rest)); break; }
      if (at > 0) node.appendChild(document.createTextNode(rest.slice(0, at)));
      node.appendChild(inlineLink(best));
      rest = rest.slice(at + best.text.length);
    }
  }

  function inlineLink(link) {
    var b = el("button", "cdbx-link", link.text);
    b.type = "button";
    b.addEventListener("click", function (ev) {
      ev.preventDefault();
      ev.stopPropagation();
      openPanel(link.kind, link.section);
    });
    // Enter is handled on keydown, whose preventDefault also drops the click the
    // browser would synthesize (no double open); Space keeps the native click.
    b.addEventListener("keydown", function (ev) {
      if (ev.key !== "Enter") return;
      ev.preventDefault();
      ev.stopPropagation();
      openPanel(link.kind, link.section);
    });
    return b;
  }

  // --- files: Ctrl+P quick open over the Files panel -------------------------
  // Ours, opt-in, and off by default: it adds a hotkey and a search box over
  // Anthropic's own Files panel and changes how the file index treats spaces.
  // The hotkey applies live; the index half applies to file-index workers
  // started after the switch flips (upstream restarts them on cwd change / idle),
  // so the note says "or after a restart" rather than pretending it is instant.
  function renderFilesQuickOpenRow(sec) {
    return sec.toggle({
      title: "Files quick open",
      sentence: "Press Ctrl+P on the Code tab to open a file by typing part of its name.",
      details: [
        "The key works at once. The better search, where a space separates two search words, reaches the file index after a restart.",
        "Off leaves the Files panel as Anthropic ships it."
      ],
      keywords: "VS Code quick-open arrow keys Enter file tab spaces split query user service files panel filter composer @ file picker index",
      ariaLabel: "open files with Ctrl+P from a quick-open box over the Files panel",
      read: "quickOpenRead",
      write: "quickOpenSet",
      isOn: function (res) { return res.enabled === true; },
      writeArg: function (next) { return next; },
      toast: function (next) {
        return next
          ? "Files quick open on - press Ctrl+P on the Code tab"
          : "Files quick open off - the Files panel is stock again";
      },
      errorPrefix: "Could not change Files quick open: "
    });
  }

  // --- models: custom models in the Code picker ------------------------------
  // Ours, applies to the next bootstrap of the page (a reload or a restart of
  // the app) and to sessions started after the flip; open sessions stop
  // routing at once but keep the model slots they were spawned with. The switch only ever
  // toggles `customModels.enabled`; the providers and models are edited in
  // Settings > Extra > Models (or the .jsonc), so the state line says how many
  // it found and the row refuses to turn on when there is nothing to list.
  function renderCustomModelsRow(sec) { return sec.toggle(customModelsRowSpec("features")); }

  // --- inference: non-Anthropic models through a third-party gateway --------
  // Ours, opt-in, and off by default: it relaxes Anthropic's own check that drops
  // a gateway model whose ID does not look Anthropic from the model list. The
  // list is built at startup, so a saved change applies on the next start; the
  // read response carries what the RUNNING app started with (activeNow) next to
  // the saved value, so the row says "after a restart" exactly while they
  // differ - the same arrangement as the transcript limits row below.
  function renderDevToolsRow(sec) {
    return sec.toggle({
      title: "Developer tools",
      sentence: "Press Ctrl+Alt+I to open the browser developer tools for the current window.",
      details: [
        "The key works at once; the entry in the app menu appears after a restart. If your organization turned developer mode off, it stays off.",
        "This switch is saved in Claude's own developer_settings.json, not in the file shown at the end of this page."
      ],
      keywords: "Chromium DevTools Toggle Dev Tools developer_settings.json profile directory official build inspector",
      ariaLabel: "allow developer tools (Ctrl+Alt+I)",
      read: "devToolsRead",
      write: "devToolsSet",
      // Opt-in: only an explicit true is on, exactly like upstream's own check.
      isOn: function (res) { return res.enabled === true; },
      writeArg: function (next) { return next; },
      toast: function (next, r) {
        var label = next ? "Developer tools allowed - Ctrl+Alt+I opens them"
          : "Developer tools disabled";
        return r && r.replacedInvalid ? label + " (replaced an unreadable developer_settings.json)" : label;
      },
      errorPrefix: "Could not change the developer tools setting: "
    });
  }

  // --- Computer Use on a background display (issue #300) -------------------
  // Experimental. Display 1 is the user's desktop; display 2 is a second display
  // (Xvfb, Xephyr, a headless sway) the user starts themselves and Computer Use
  // works on instead. The executor reads the key at every Computer Use start, so
  // the switch applies from the next one; the row's "Set up" opens a page of its
  // own in this same panel (candidates, previews, restrictions, recipes, Test).
  // Everything it shows comes from the cuBackground* bridge (main side:
  // cdb-cubg:* in js/extra_settings_main.js), which refuses the user's own
  // display and never takes an env map from here.
  var CUBG_API = ["cuBackgroundRead", "cuBackgroundSet", "cuBackgroundCandidates", "cuBackgroundProbe",
    "cuBackgroundThumbnail", "cuBackgroundTest", "cuBackgroundTools"];

  function cubgApiOk() {
    return !!api && CUBG_API.every(function (n) { return typeof api[n] === "function"; });
  }

  // A small pill after a title. One style for every experimental feature, so
  // the word means the same thing wherever it appears.
  function experimentalBadge(text) {
    var b = el("span", "cdbx-exp", text || "Experimental");
    b.title = "Experimental: works, but may change or be removed";
    return b;
  }

  // The executor is chosen once at startup: on a KDE Plasma session that runs
  // the kwin executor (or would, had the switch been off), a flip only takes
  // effect after a restart. The main side says so in startedWith.
  function cubgRestartOwed(on, res) {
    var sw = res && res.startedWith;
    return !!(sw && sw.restartOnChange === true && typeof sw.enabled === "boolean" && on !== sw.enabled);
  }

  // Where a change applies, said the same way in the row note, the setup
  // page and the toasts: from the next Computer Use start, or - on a KDE
  // session that picked its Computer Use mode at startup - after a restart.
  function cubgKwin(res) {
    return !!(res && res.startedWith && res.startedWith.restartOnChange === true);
  }
  function cubgApplies(res) {
    return cubgKwin(res)
      ? "On this KDE session a change takes effect after a restart: Computer Use picked its mode when the app started."
      : "Applies live, from the next Computer Use start - no restart.";
  }
  function cubgName(kind, display) {
    return (kind === "x11" ? "X11 display " : "Wayland display ") + display;
  }

  // `host` takes the row (the page's Options section); `panel` is the whole
  // panel the setup page replaces (defaults to host).
  function renderCuBackgroundRow(host, panel) {
    panel = panel || host;
    // The setup page needs every channel; an older preload gets no row at all.
    if (!cubgApiOk()) return;
    var lastRes = null;
    var row = host.toggle({
      title: "Computer Use on a background display",
      badge: "Experimental",
      sentence: "Claude works on a second, separate display, so you can keep using your mouse and windows.",
      caution: "Computer Use refuses to act while that display is not running.",
      details: cubgDetails(null),
      keywords: "xvfb xephyr headless sway display 2 virtual",
      ariaLabel: "let Computer Use work on a background display instead of your desktop",
      read: "cuBackgroundRead",
      write: "cuBackgroundSet",
      // The downstream Windows build carries this page; its main side answers
      // "Linux only" and the row must not appear there.
      hideIf: function (res) { return failed(res) && /Linux only/.test(reason(res)); },
      isOn: function (res) {
        lastRes = res;
        return res.enabled === true;
      },
      state: function (on, res) {
        var cfg = res && res.config;
        if (on && res && res.valid === false) return "setting invalid, Computer Use refuses to act";
        if (!cfg) return on ? "" : "no display chosen yet (Set up)";
        return cubgName(cfg.kind, cfg.display) + (on ? "" : " saved");
      },
      // Owed only on a KDE session that chose its mode at startup: no standing tag.
      restartOwed: cubgRestartOwed,
      restartTag: false,
      // Only `enabled` travels: the main side keeps the chosen display.
      writeArg: function (next) { return { enabled: next }; },
      toast: function (next) {
        if (cubgRestartOwed(next, lastRes)) return "Saved - restart the app for it to take effect on this KDE session";
        return next ? "Background display on - applies from the next Computer Use start"
          : "Background display off - Computer Use works on your desktop again from its next start";
      },
      errorPrefix: "Could not change the background display: "
    });
    if (!row) return;
    row.onState = function (on, res) {
      row.row.setDetails(cubgDetails(res).concat(on && res && res.valid === false ? ["Invalid setting: " + res.error] : []));
    };
    var setup = button("Set up", "cdbx-btn", function () { renderCuBackground(panel); });
    setup.title = "Choose the display, preview it, test it";
    row.row.aside.insertBefore(setup, row.row.aside.firstChild);
    return row;
  }
  function cubgDetails(res) {
    return [
      "You start that display yourself (Xvfb, Xephyr or a headless sway) and choose it with Set up, where the commands are.",
      "While this is on and the display is not running, Computer Use refuses to act; it never falls back to your own desktop.",
      cubgApplies(res)
    ];
  }

  // --- Computer Use: wlroots-bridge on other Wayland compositors (#400) ----
  // Off by default. Main side: cdb-cu-wlr:* in js/extra_settings_main.js;
  // js/cu_mode_preamble.js reads the key once at app start, so a change takes
  // effect after a restart. Where the switch can never apply (eligible false)
  // the row stays usable, so the stored value survives, and says so.
  function cuWlrRestartOwed(on, res) {
    return !!res && res.eligible === true && typeof res.setting === "boolean" && on !== res.setting;
  }
  function renderCuWlrootsRow(host, panel, ctx) {
    var lastRes = null;
    var sess = el("p");
    sess.setAttribute("data-cdbx-wlr-session", "1");
    sess.hidden = true;
    var limits = el("p", null, "What such a session does not get: screenshots are not filtered by app, " +
      "clicks are not checked against the window under them, and there is no Escape stop key. Cloud Cowork and " +
      "Dispatch are offered the computer tools on this session too.");
    limits.setAttribute("data-cdbx-wlr-limits", "1");
    var row = host.toggle({
      title: "Use wlroots-bridge on other Wayland compositors",
      sentence: "Tries a direct way to control the screen on lesser-known Wayland desktops such as labwc.",
      details: [
        "It is for compositors other than sway, Hyprland, niri and Umbriel that offer the wlroots protocols. " +
        "When Claude starts, it asks wlroots-bridge whether it can serve the session and uses it if so. " +
        "Otherwise Computer Use keeps its fallback (XWayland or ydotool).",
        "It is not used on GNOME or KDE. Your choice is kept.",
        limits,
        sess
      ],
      keywords: "labwc owlbox river wayfire wlroots bridge wayland compositor xwayland fallback probe ydotool computeruse",
      ariaLabel: "use wlroots-bridge on other Wayland compositors",
      read: "cuWlrRead",
      write: "cuWlrSet",
      // The downstream Windows build carries this page; its main side answers
      // "Linux only" and the row must not appear there.
      hideIf: function (res) { return failed(res) && /Linux only/.test(reason(res)); },
      isOn: function (res) {
        lastRes = res;
        return res.enabled === true;
      },
      restartOwed: cuWlrRestartOwed,
      // "This desktop" speaks about this switch: read the status again.
      settled: function () { if (ctx && ctx.reread) ctx.reread(); },
      // Where the switch has no effect (Details say why), never a promise.
      state: function (on, res) {
        if (res && res.eligible === false) return "not used on this desktop";
        return on ? "used where it can serve the session" : "";
      },
      writeArg: function (next) { return next; },
      toast: function (next) {
        return cuWlrRestartOwed(next, lastRes) ? "Saved - restart the app for it to take effect" : "Saved";
      },
      errorPrefix: "Could not change the setting: "
    });
    if (!row) return;
    row.onState = function (on, res) {
      // A .jsonc that does not parse locks the row without having set anything.
      if (res.broken) {
        row.row.lock(false);
        row.row.setState("Off - " + res.broken);
        row.toggle.title = res.broken;
      }
      if (res.eligible !== false) return;
      var lost = res.lost;
      sess.textContent = "On this session" + (res.session ? " (" + res.session + ")" : "") + " this switch has no " +
        "effect: " + (lost
          ? "the desktop is named " + lost.desk + ", but " + lost.name + " is not set in Claude's environment. Start " +
            "Claude from inside the " + lost.desk + " session; on another compositor, the desktop has to carry its " +
            "own name. Your choice is kept."
          : "it is only for Wayland sessions other than GNOME and KDE where none of sway, Hyprland, niri or " +
            "Umbriel was recognised and no background display is set. Your choice is kept.");
      sess.hidden = false;
      // Only this case has something the user can do about it: keep it visible.
      row.row.setCaution(lost ? lost.name + " is not set: start Claude from inside the " + lost.desk + " session." : "");
    };
    return row;
  }

  // --- Cowork (Linux) and Computer Use (two Extra entries) ------------------
  // Cowork and Computer Use are upstream features everyone expects to work, so
  // they have their own pages rather than rows among the community add-ons.
  //   "Cowork (Linux)" (kind "cowork"): two outcomes (cloud tasks, the VM) with
  //   one "Set up" button, and every check and command under "Manual setup and
  //   details" (renderCowork and the CW_ tables).
  //   "Computer Use" (kind "cu"): Status (policy, this desktop, who uses it) and
  //   Options (our Computer Use switches).
  // Both draw from the same status read, each only its own sections and the
  // actions that apply. Opening a page, Re-check and the end of each action are
  // the only status reads; nothing here polls.
  // Main side: cdb-cu-status:* in js/extra_settings_main.js. No call takes an
  // argument; the main side decides every path it runs, and the pkexec actions
  // carry the exact command it runs and what that changes, shown before
  // anything runs.
  var CUS_API = ["cuStatusRead", "cuStatusTpmEnable", "cuStatusTpmDisable", "cuStatusResetScreenSharing"];
  var CUS_WORD = { ok: "OK", action: "Needs action", na: "Not available", unknown: "Unknown" };
  var CUS_TITLES = { desktop: "This desktop", tpm: "Device key (TPM)", cloud: "Cloud Cowork and Dispatch",
    kvm: "KVM (/dev/kvm)", vsock: "VM socket (/dev/vhost-vsock)", vmTools: "QEMU, OVMF and virtiofsd", vm: "Local VM",
    lock: "In use by a session", ssh: "Sessions over SSH" };
  // What enabling exposes, in full: Details of "TPM access" and "VM access (KVM)".
  // Main's dialogs (__cdbEx_SETUP_TEXT, __cdbEx_CUS_TPM_CONFIRM) are the consent
  // and stay short; the advice about the lockout password is only here.
  var CUS_TPM_RISK = [
    "This gives access to every account that logs in at this computer's screen (the active local seat), and only to /dev/tpmrm0, never to /dev/tpm0.",
    "Any program such an account runs can then use the TPM. That includes clearing it, which destroys keys sealed in it, such as LUKS (systemd-cryptenroll) or BitLocker disk-encryption keys. It also includes triggering its dictionary-attack lockout, or setting its owner or lockout password.",
    "To stop other programs from clearing the TPM, set a lockout password and keep it safe: sudo tpm2_changeauth -c lockout YOUR_PASSWORD. Do not set an owner password for this: it does not prevent clearing, and Claude's device key can stop working after the next start."
  ];
  var CUS_VM_RISK = [
    "This gives access to every account that logs in at this computer's screen (the active local seat), and only to /dev/kvm and /dev/vhost-vsock.",
    "Any program such an account runs can then start hardware-accelerated virtual machines, which exposes the kernel's KVM code to it. Many distributions already give /dev/kvm to every local user. It does not give root access."
  ];

  function cuStatusApiOk() {
    return !!api && CUS_API.every(function (n) { return typeof api[n] === "function"; });
  }

  // The Computer Use switches, under Options on the Computer Use page.
  var CU_ROWS = [
    renderCuCodeSessionsRow,
    renderCuAskRow,
    renderCuEscapeAbortRow,
    renderCuBackgroundRow,
    renderCuWlrootsRow,
    renderCuAxRow,
    renderCuGlowRow,
    renderCuDrawnCursorRow
  ];

  // What the wlroots-bridge mask does not cover (doctor screenshot_mask_gaps).
  var CUS_GAP_NAMES = { popups: "popup menus", layer_shell_top_overlay: "panels and overlays", xwayland_unmanaged: "XWayland menus and tooltips" };
  function cusGapName(g) { return CUS_GAP_NAMES[g] || String(g).replace(/_/g, " "); }
  var CUS_CUT_NAMES = { popups_outside_window: "an approved app's own menus where they reach past its window", xwayland_unmanaged: "XWayland menus and tooltips that cannot be matched to an approved window" };
  function cusCutName(g) { return CUS_CUT_NAMES[g] || String(g).replace(/_/g, " "); }

  // The status line under "This desktop": what screenshots show here. Facts
  // from main (cdb-cu-status:read `screenshots`); null draws nothing.
  function cusShotsLine(s) {
    if (!s || typeof s !== "object") return null;
    var where = typeof s.session === "string" && s.session ? s.session : "this desktop";
    if (s.kwin === true) {
      if (s.filtering === "filtered") return "Screenshots show only approved apps (on this KDE session Claude always asks before it controls an app).";
      if (s.filtering === "whole") return "On this session (" + where + ") screenshots show the whole screen, including apps you did not approve.";
      return "Screenshots: unknown - Computer Use did not start in this run.";
    }
    if (s.ask === false) return "Screenshots show the whole screen and every app can be controlled: Ask before Computer Use controls an app is off.";
    if (s.filtering === "filtered") {
      var gaps = Array.isArray(s.gaps) ? s.gaps.filter(function (g) { return typeof g === "string" && g; }) : [];
      // Per-window capture (popups_outside_window reported): its gaps leave
      // something out of the image, they do not show more.
      var top = gaps.indexOf("popups_outside_window") >= 0;
      var cut = gaps.filter(function (g) { return g === "popups_outside_window" || (top && g === "xwayland_unmanaged"); });
      var leak = gaps.filter(function (g) { return cut.indexOf(g) < 0; });
      return "Screenshots show only approved apps." + (leak.length ? " Not covered on this desktop: " + leak.map(cusGapName).join(", ") + "." : "") + (cut.length ? " Left out of screenshots here: " + cut.map(cusCutName).join("; ") + "." : "");
    }
    if (s.filtering === "whole") return "On this session (" + where + ") screenshots show the whole screen, including apps you did not approve.";
    return "Screenshots: unknown - Computer Use did not start in this run.";
  }

  function cusWhere(act) {
    return act.where === "host"
      ? "Run this on the host, not inside this container or sandbox:"
      : "Run this in a terminal:";
  }

  // Policy restrictions on Computer Use (cdb-cu-status:read `policy`): every
  // gate of upstream's enable gate that is active, one sentence each saying
  // what, who set it and what the user can do. "none" and "unknown" draw
  // nothing; the app ids come from Anthropic's server and are text only.
  var CUS_MANAGED_FILE = "/etc/claude-desktop/managed-settings.json";
  function cusPolicyTexts(policy) {
    var p = policy && typeof policy === "object" ? policy : {};
    var out = [];
    var c = p.compliance && p.compliance.state;
    if (c === "restricted") {
      out.push({ key: "compliance", text: "Your Claude organization's compliance (HIPAA) settings turn Computer Use off. " +
        "Nothing on this computer changes that: ask your organization's admin. After the setting changes, or if you " +
        "switched organizations, restart Claude." });
    }
    var m = p.managed && p.managed.state;
    if (m === "off") {
      out.push({ key: "managed", text: "An administrator of this computer turned Computer Use off: computerUseEnabled is " +
        "false in its device management settings (on Linux " + CUS_MANAGED_FILE + "). Only an administrator of this " +
        "computer can change it; restart Claude afterwards." });
    } else if (m === "unreadable") {
      out.push({ key: "managed", text: "Claude could not read this computer's device management settings (on Linux " +
        CUS_MANAGED_FILE + ") when it started, so Computer Use stays off. Restart Claude to read them again; if it stays " +
        "off, ask an administrator of this computer to fix that file." });
    }
    var a = p.allowedApps && p.allowedApps.state;
    if (a === "list") {
      var apps = Array.isArray(p.allowedApps.apps) ? p.allowedApps.apps.filter(function (x) { return typeof x === "string" && x; }) : [];
      var n = typeof p.allowedApps.count === "number" && p.allowedApps.count >= apps.length ? p.allowedApps.count : apps.length;
      var named = apps.join(", ") + (n > apps.length ? ", and " + (n - apps.length) + " more" : "");
      var lead = "Your Claude organization allows Computer Use only for a list of apps (" + n +
        (n === 1 ? " app" : " apps") + (named ? ": " + named : "") + "). ";
      var ask = " Ask your organization's admin about the list; nothing on this computer changes it.";
      var eff = p.allowedApps.effect;
      if (eff === "off-wayland") {
        out.push({ key: "allowedApps", text: lead + "On a Wayland session Computer Use is off while such a list exists, " +
          "the same as in Anthropic's own build." + ask });
      } else if (eff === "off-cannot-enforce") {
        out.push({ key: "allowedApps", text: lead + "Anthropic's own build enforces that list app by app on X11, but this " +
          "build cannot yet: it names apps by their desktop entry, while the list names them the way Anthropic's build does " +
          "(by program), so it keeps Computer Use off rather than risk controlling an app outside the list. That is stricter " +
          "than Anthropic's build." + ask });
      } else {
        out.push({ key: "allowedApps", text: lead + "This build keeps Computer Use off while the list exists (on Wayland " +
          "Anthropic's own build does the same; on X11 it enforces the list per app, which this build cannot do yet)." + ask });
      }
    } else if (a === "unreadable") {
      out.push({ key: "allowedApps", text: "The allowed-apps list Anthropic's server sent for your organization could not " +
        "be read, so Computer Use stays off, as in Anthropic's own build on every platform. It clears by itself when the " +
        "server sends a readable list (or none) on its next refresh; restarting Claude asks the server at once. If it " +
        "stays, ask your organization's admin." });
    }
    return out;
  }
  // The Computer Use page's status read. wait: the element for the wait line and
  // a failed read; view: { reset(), draw(st, rows, acts, actions) }, the page's own
  // rows (cuStatusRows); onState(st): after every read. Answers Re-check.
  function renderCuStatusBlock(wait, view, recheck, onState) {
    var running = false;
    var slowTimer = null;
    // Only the newest read draws: an older one may answer after it.
    var reads = 0;
    function stopSlowTimer() { if (slowTimer !== null) { clearTimeout(slowTimer); slowTimer = null; } }
    function load() {
      stopSlowTimer();
      clear(wait);
      view.reset();
      var line = wait.appendChild(el("div", "cdbx-empty cdbx-cus-wait"));
      line.setAttribute("role", "status");
      line.setAttribute("aria-busy", "true");
      line.appendChild(el("span", "cdbx-spin"));
      var text = line.appendChild(el("span", "cdbx-cus-wait-t", "Checking this desktop..."));
      // One timer: the bridge check normally answers at once; only a hung
      // portal makes it run to main's 8 s timeout.
      slowTimer = setTimeout(function () {
        slowTimer = null;
        text.textContent = "Checking this desktop... This can take up to 8 seconds.";
      }, 2000);
      recheck.disabled = true;
      var mine = ++reads;
      function over(why) {
        if (mine !== reads) return false;
        stopSlowTimer();
        recheck.disabled = false;
        clear(wait);
        view.reset();
        if (why) wait.appendChild(el("div", "cdbx-error", "The status is unavailable: " + why));
        return !why;
      }
      api.cuStatusRead().then(function (st) {
        if (!over(failed(st) ? reason(st) : "")) return;
        view.draw(st, st.rows || {}, st.actions || {}, {
          running: function () { return running; }, busy: function (on) { running = on; }, reload: load
        });
        if (typeof onState === "function") onState(st);
      }, function (err) { over(errText(err)); });
    }
    // Re-check, also for a switch whose change the status reports (the caller
    // gets it); while an action runs, its own end reads again.
    function reread() { if (!running) load(); }
    recheck.addEventListener("click", reread);
    load();
    return reread;
  }

  // --- Computer Use: the Status rows on the page frame ----------------------
  // One set of rows, filled by every status read (renderCuStatusBlock calls
  // reset() before a read and draw() with its answer). Policy restrictions are a
  // notice: they explain "off" completely.
  var CUS_DESK_SENTENCE = { ok: "Claude can see and control this desktop.",
    action: "Computer Use needs your attention on this desktop.",
    na: "Computer Use is not available on this desktop.",
    unknown: "Claude could not check this desktop." };
  var CUS_SESSION_LINE = "Only one session can control the computer at a time; others are refused until it is done.";

  function cuStatusRows(page, sec) {
    function statusRow(key, title) {
      var row = sec.row({ title: title, sentence: "", keywords: key });
      row.node.setAttribute("data-cus", key);
      row.node.classList.add("cdbx-cus-row");
      row.show(false);
      return row;
    }
    var desk = statusRow("desktop", CUS_TITLES.desktop);
    var lock = statusRow("lock", CUS_TITLES.lock);
    var ssh = statusRow("ssh", CUS_TITLES.ssh);

    var shotsLine = el("p", "cdbx-cus-shots");
    var io = null;
    var reset = button("Reset screen sharing", "cdbx-btn", function () {
      if (!io || io.running()) return;
      var act = io;
      act.busy(true);
      reset.disabled = true;
      function done() { act.busy(false); reset.disabled = false; act.reload(); }
      api.cuStatusResetScreenSharing().then(function (r) {
        if (failed(r)) toast("Could not reset screen sharing: " + reason(r), true);
        else toast((r.lines || []).join("\n") || "Screen sharing reset");
        done();
      }, function (err) {
        toast("Could not reset screen sharing: " + errText(err), true);
        done();
      });
    });
    reset.title = "Forget the remembered screen-sharing choice; the next Computer Use task asks again";
    reset.hidden = true;
    desk.control(reset);

    // Tasks in Anthropic's cloud need the device key too, which is Cowork's page.
    var cloud = sec.row({ title: "Cloud tasks", keywords: "device key tpm cowork dispatch cloud",
      sentence: "Whether tasks in Anthropic's cloud can use this screen." });
    var cross = el("span");
    cross.setAttribute("data-cdbx-cross", "cowork");
    cross.appendChild(inlineLink({ text: "Open Cowork (Linux)", kind: "cowork", section: "cloud" }));
    cloud.control(cross);
    var KEY_LINE = "They use a device key kept in this computer's TPM.";
    cloud.setDetails([KEY_LINE]);

    function fill(row, r, sentence) {
      var status = CUS_WORD[r.status] ? r.status : "unknown";
      row.setPill(status, CUS_WORD[status]);
      row.setSentence(sentence || r.fact);
      row.show(true);
    }

    return {
      reset: function () {
        [desk, lock, ssh].forEach(function (row) { row.show(false); });
        cloud.setPill("");
        page.notice("policy", null);
      },
      draw: function (st, rows, acts, actions) {
        io = actions;
        var policy = cusPolicyTexts(st.policy);
        if (policy.length) {
          var ul = el("ul", "cdbx-notice-list");
          policy.forEach(function (p) {
            ul.appendChild(el("li", null, p.text)).setAttribute("data-policy", p.key);
          });
          page.notice("policy", { tone: "warn", title: "Computer Use is off on this computer", blocks: [ul] });
        }

        var d = rows.desktop && typeof rows.desktop === "object" ? rows.desktop
          : { status: "unknown", fact: "no answer for this row", note: "" };
        var status = CUS_WORD[d.status] ? d.status : "unknown";
        var fact = String(d.fact || "");
        // The main side's fact is the next step; a long one goes to Details only.
        var shown = status === "ok" && !/^background display/.test(fact) ? CUS_DESK_SENTENCE.ok
          : fact && fact.split(/\s+/).length <= 25 ? fact : CUS_DESK_SENTENCE[status];
        fill(desk, d, shown);
        desk.setCaution(policy.length ? "Computer Use stays off while the restriction above applies." : "");

        var shots = cusShotsLine(st.screenshots);
        var whole = false;
        desk.setState("");
        if (shots) {
          var s = st.screenshots;
          var filtering = s.ask === false && s.kwin !== true ? "off" : s.filtering;
          shotsLine.textContent = shots;
          shotsLine.setAttribute("data-filtering", String(filtering));
          whole = filtering === "off" || filtering === "whole";
          var gaps = filtering === "filtered" && /Not covered on this desktop/.test(shots);
          desk.setState(whole ? "Screenshots: whole screen" : gaps ? "Screenshots: some surfaces not covered"
            : filtering === "filtered" ? "Screenshots: approved apps only" : "Screenshots: unknown", whole || gaps);
        }
        var offered = acts.resetScreenSharing === true;
        reset.hidden = !offered;
        desk.setDetails([
          shown !== fact ? fact : "", d.note || "",
          offered ? "Reset screen sharing forgets the remembered permission; the next task asks you again." : "",
          CUS_SESSION_LINE,
          policy.length ? "Computer Use stays off while the restriction above applies; this row checks only the desktop side." : "",
          shots ? shotsLine : null
        ]);

        var lk = st.lock && typeof st.lock === "object" ? st.lock : null;
        if (lk && lk.state === "held") {
          fill(lock, { status: "action",
            fact: (lk.kind === "code" ? "A Code session" : "A Claude session") + " is using Computer Use right now." });
          lock.setDetails(["Only one session controls this computer at a time; other sessions are refused until it is done. To free it, " +
            "let that session's task finish or stop that session. The hold lives only in the running app: if it does not " +
            "clear after that session has ended, restarting Claude clears it."]);
        } else if (lk && lk.state === "unknown") {
          fill(lock, { status: "unknown", fact: "Could not read whether a session is using Computer Use right now." });
          lock.setDetails([]);
        }
        if (st.policy && st.policy.sshCli && st.policy.sshCli.state === "on") {
          fill(ssh, { status: "na",
            fact: "Computer Use is not available to sessions whose Claude Code runs on another computer over SSH." });
          ssh.setDetails(["Anthropic's server has this rule on for your account. If your session runs Claude Code on a remote host " +
            "over SSH, start a session on this computer to use Computer Use here."]);
        }

        var c = rows.cloud && typeof rows.cloud === "object" ? rows.cloud : null;
        if (st.mode === "3p") {
          cloud.setPill("na", "Not used");
          cloud.setSentence("Cloud tasks are not available in 3P mode.");
          cloud.setDetails([KEY_LINE]);
        } else {
          var cs = c && CUS_WORD[c.status] ? c.status : "";
          cloud.setPill(cs, cs ? CUS_WORD[cs] : "");
          cloud.setSentence(cs === "ok" ? "Tasks in Anthropic's cloud can use this screen."
            : cs === "na" ? "Tasks in Anthropic's cloud cannot use this screen; see Details."
              : cs !== "action" ? "Claude does not know yet whether tasks in Anthropic's cloud can use this screen."
                // What an Enable or a group gives; the other causes are in Details.
                : /^(needs|noseat|seat|foreign|nixos-on)$/.test(st.setup && st.setup.cloud) ? "Tasks in Anthropic's cloud need one more permission to use this screen."
                  : "Tasks in Anthropic's cloud need one more step to use this screen; see Details.");
          cloud.setDetails([KEY_LINE, c && c.fact ? String(c.fact) : ""]);
        }
        page.touch();
      }
    };
  }

  // "How Cowork chooses where a task runs": a closed help block at the top of
  // the Cowork (Linux) page (facts as of 4.23118.0).
  // Links are fixed URLs on plain anchors
  // that open a new window (upstream's window-open handling decides where);
  // nothing here hands a URL to main. In 3P only the local line applies.
  var CUS_HELP_DOC = "https://github.com/patrickjaja/claude-desktop-extra/blob/master/docs/cowork.md#how-cowork-chooses-cloud-or-local";
  var CUS_HELP_LINKS_1P = [
    ["Admin settings - Cowork", "https://claude.ai/admin-settings/cowork"],
    ["Admin settings - Capabilities", "https://claude.ai/admin-settings/capabilities"],
    ["docs/cowork.md", CUS_HELP_DOC]
  ];

  // Extra -> Cowork (Linux). Two outcomes, what is left to do for them, and the
  // whole of it by hand in a folded section. Main says which state each outcome is
  // in (cdb-cu-status:read `setup`), what is missing and how it can be set here;
  // this page has the words. "Set up" names nothing: main looks again, asks in a
  // system dialog and runs the helper (cdb-cu-status:setup).
  var CW_CLOUD = "Cloud tasks can use this computer";
  var CW_VM = "Tasks can run in a VM on this computer";
  var CW_SETUP = "Set up Cowork on this computer";
  var CW_SET = ["action", "Restart needed", "The permission is set; it takes effect after a restart."];
  var CW_SEAT = ["action", "Needs one step", "The permission is set, but it does not reach this session."];
  var CW_NOSEAT = ["action", "Needs one step", "Claude found no login of yours at this computer's screen, so this needs a group instead."];
  var CW_NIXON = ["action", "Needs one step", "The NixOS option is on, but there is no access yet; rebuild and restart the computer."];
  var CW_NIXMORE = "If this stays, run claude-desktop --diagnose in a terminal.";
  var CW_FOREIGN = ["action", "Needs one step", "Another file sits where the permission rule belongs, and it is not replaced."];
  var CW_LATER = ["unknown", "Unknown", "Claude has not reported this yet; open Cowork once, then Re-check."];
  // "claude-desktop --diagnose" for the profile that runs, once a status read named it.
  var diagCmd = "claude-desktop --diagnose";
  function noteDiag(st) {
    if (st && /^claude-desktop --diagnose( --profile=[A-Za-z0-9_-]+)?$/.test(st.diagnose)) diagCmd = st.diagnose;
  }
  function withDiag(text) { return typeof text === "string" ? text.replace("claude-desktop --diagnose", diagCmd) : text; }
  // state -> [pill, its word, one sentence, more for Details]
  var CW_CLOUD_STATES = {
    needs: ["action", "Needs setup", "Cloud tasks can work with your files, but need one permission to use the screen, mouse and keyboard."],
    session: ["action", "Needs setup", "This works now, but no rule keeps it; it can end when you log out."],
    restart: CW_SET, seat: CW_SEAT, foreign: CW_FOREIGN, noseat: CW_NOSEAT, "nixos-on": CW_NIXON.concat(CW_NIXMORE),
    ok: ["ok", "Ready", "Cloud tasks can use the screen, mouse and keyboard of this computer."],
    notpm: ["na", "Not possible", "This computer has no TPM 2.0; cloud tasks still work with your files."],
    "3p": ["na", "Not used", "Cloud tasks are not available in 3P mode."],
    register: ["action", "Needs one step", "Open the Cowork tab once so that Anthropic registers this computer.",
      "Then press Re-check. If this stays, run claude-desktop --diagnose in a terminal."],
    held: ["na", "Not possible", "Computer Use is switched off, by you, your organization or Anthropic."],
    nobridge: ["na", "Not possible", "Cloud tasks can work with your files, but Claude cannot control the screen on this Wayland desktop."],
    unreported: CW_LATER.concat("Claude reports it when it connects this computer. That does not happen while you are signed out, or while your organization has remote tools off."),
    rotated: ["unknown", "Unknown", "Claude's log began again since it started; restart Claude to see this."],
    "log-error": ["unknown", "Unknown", "Claude's log could not be read, so this is not known."],
    unreachable: ["action", "Needs one step", "Claude could not look up this computer's key at claude.ai; check the connection, then restart Claude."],
    keyless: ["action", "Needs one step", "Claude can use the TPM but has no device key; run claude-desktop --diagnose in a terminal to see why."],
    "key-owner": ["action", "Needs one step", "The TPM has an owner password, so Claude cannot create its device key."],
    "key-unusable": ["action", "Needs one step", "Claude can open the TPM but could not use it; an owner password on the TPM is a known cause."],
    "tpm-error": ["unknown", "Unknown", "Claude could not read the TPM device, so this is not known."]
  };
  // Details for "key-owner" and "key-unusable".
  function cwKeyBlocks(key) {
    return [key === "owner" ? "Claude creates its device key with the TPM's empty owner password, so it fails while another one is set."
      : "Possible cause: the TPM has an owner password. Claude creates its device key with the empty one.",
      "To remove the owner password, run this in a terminal with the password that is set now. Then restart Claude:", { cmd: "sudo tpm2_changeauth -c owner -p OLD_PASSWORD" },
      "Other programs may use that password: ask whoever set it. It can also stay if a suitable storage key is stored in the TPM at 0x81000001.",
      key === "owner" ? "" : withDiag("If there is no owner password, run claude-desktop --diagnose in a terminal for the full report.")];
  }
  var CW_VM_STATES = {
    needs: ["action", "Needs setup", "Claude has no permission yet to start a virtual machine."],
    restart: CW_SET, seat: CW_SEAT, foreign: CW_FOREIGN, noseat: CW_NOSEAT, "nixos-on": CW_NIXON.concat(CW_NIXMORE),
    ok: ["ok", "Ready", "The VM starts when you open Cowork or when a scheduled task runs."],
    packages: ["action", "Packages missing", ""],
    module: ["action", "Needs one step", "The kernel module vhost_vsock is not loaded; Claude talks to the VM through it."],
    modfail: ["action", "Needs one step", "The kernel module vhost_vsock did not load; Claude talks to the VM through it."],
    novirt: ["na", "Not possible", "Turn on virtualization (VT-x or AMD-V) in the firmware settings of this computer.",
      "The device /dev/kvm is missing. That is also so inside a virtual machine that does not pass virtualization on."],
    nokernel: ["na", "Not possible", "The running Linux kernel has no vhost-vsock; if it was just updated, restart the computer."],
    debian12: ["na", "Not possible", "Debian 12 has no usable virtiofsd, so the VM is not available here."],
    unreported: CW_LATER,
    noprobe: ["unknown", "Unknown", "Claude's own check of the VM cannot be read in this build."],
    "kvm-error": ["unknown", "Unknown", "Claude could not read the KVM devices, so this is not known."]
  };
  // What it means for tasks that the VM cannot be used, from upstream's own rule
  // (`vmApartFromTasks` / whyTasksHaveNoShell, v20.10192.0). 3P keeps Claude Code
  // outside the VM, so its tasks run on and only their commands are missing. 1P has no
  // local tasks then, only the cloud. Not for a state that says "Unknown".
  var CW_NOVM_3P = "Tasks still run here, but without a shell.";
  var CW_NOVM_MORE = {
    "3p": "Without the VM, a task can still read and change files, but it cannot run commands.",
    "1p": "Without the VM, tasks can run only in Anthropic's cloud, not on this computer."
  };
  var CW_CHECKS = [
    ["tpm", "Claude keeps this computer's identity key in the TPM; cloud tasks trust only a device with that key."],
    ["cloud", "Cloud tasks reach this screen only through a device with that key that offers computer tools."],
    ["kvm", "The VM needs KVM; without it Claude offers only cloud Cowork; in 3P mode tasks still run here, without a shell."],
    ["vsock", "Claude talks to the VM through this device."],
    ["vmTools", "The programs the VM needs, as Claude found them when it started."],
    ["vm", "Whether the VM is running at this moment."]
  ];
  // Seen next to a command that replaces the button (the button's own dialog names
  // the same risks, __cdbEx_SETUP_TEXT in main).
  var CW_RISK_LINE = {
    tpm: "Everyone who logs in at this screen, and any program they run, can then use the TPM - and could clear it, which destroys disk-encryption keys stored in it.",
    kvm: "Everyone who logs in at this screen can then start virtual machines; it gives no administrator rights."
  };
  var CW_FINAL = " Until the computer restarts, a device event can give the access back; restart the computer to make it final.";
  // "Manual setup and details": each access, what it changes and how to undo it.
  // The commands and the rule are main's own strings.
  var CW_ACCESS = {
    tpm: { title: "TPM access", name: "TPM", keywords: "udev rule tss",
      sentence: "Lets everyone who logs in at this screen use the TPM, and even clear it; cloud tasks need it to use the screen.",
      risk: CUS_TPM_RISK,
      rule: "The rule gives the user at the active local seat access to the TPM resource manager, and nothing else:",
      apply: "Then it reloads udev, so access starts without logging out:",
      undo: "This removes the link, only while it points at this package's rule, and every extra access entry (ACL) on the device, also one you set yourself; a udev rule that still applies gives its access back." + CW_FINAL,
      after: "Claude itself notices after it restarts; no new login is needed.",
      doc: "docs/computer-use.md" },
    kvm: { title: "VM access (KVM)", name: "KVM", keywords: "udev rule kvm vhost_vsock module",
      sentence: "Lets everyone who logs in at this screen start virtual machines, so that tasks can run here.",
      risk: CUS_VM_RISK,
      rule: "The rule gives the user at the active local seat access to these two devices, and nothing else:",
      apply: "Then it loads the module and reloads udev, so access starts without logging out:",
      undo: "This removes both links, only while they point at this package's files, and every extra access entry (ACL) on the devices, also one you set yourself; a udev rule that still applies gives its access back." + CW_FINAL,
      after: "Claude itself notices after it restarts; the vhost_vsock module stays loaded.",
      doc: "docs/cowork.md" }
  };
  // Next to the commands that undo it by hand (they end with setfacl -b).
  function cwByHand(cmd) {
    return /\bsetfacl -b\b/.test(cmd) ? "The commands remove the rule and end the access at once. The last one, setfacl -b, removes every extra access entry (ACL) on the device, " +
      "also one that another rule or you set. A rule that still applies gives its access back at the next event of the device. " +
      "If setfacl is not installed, install the acl package and run the last line again, or restart the computer." + CW_FINAL : "";
  }
  function cwAccessBlocks(a, en, dis) {
    var out = [{ h: "Before you enable it" }].concat(a.risk);
    if (en) {
      out.push({ h: "Enable" });
      if (en.disabled) out.push(en.disabled + ".");
      if (en.kind === "pkexec") {
        out.push(en.disabled ? "This is the command:" : "The button runs this command; you can also run it in a terminal:", { cmd: en.command },
          "It links this package's rule into udev's folder (link -> rule file):", { cmd: en.link + " -> " + en.target }, a.rule, { cmd: en.rule });
        if (en.mlink) {
          out.push("It also links a file that loads the vhost_vsock module at every start of the computer:", { cmd: en.mlink + " -> " + en.mtarget });
        }
        out.push(a.apply, { cmd: en.apply });
      } else if (en.kind === "noseat") {
        out.push("The permission rule helps only the person at this computer's screen, and Claude found no login of yours there.");
        if (en.text) out.push("Join the device's group instead, then log out and back in:", { cmd: en.text });
        else out.push("The device has no group you could join: log in at this computer's screen and set it up there.");
      } else {
        out.push(en.kind === "nixos" ? "Add this to your NixOS configuration, then rebuild and restart Claude:" : cusWhere(en), { cmd: en.text });
      }
      if (a.name === "KVM") out.push("Claude looks for the VM once per run, so restart it afterwards.");
    }
    if (dis) {
      out.push({ h: "Undo" });
      if (dis.disabled) out.push(dis.disabled + ".");
      if (dis.kind === "pkexec") {
        out.push((dis.disabled ? "" : a.undo + " ") + a.after, { cmd: dis.command });
        if (en && en.undoManual) out.push("Or by hand:", { cmd: en.undoManual }, cwByHand(en.undoManual));
      } else {
        out.push(cwByHand(dis.text) || a.undo, a.after, cusWhere(dis), { cmd: dis.text });
      }
    }
    out.push("More: " + a.doc + " in the claude-desktop-extra repository.");
    return out;
  }
  function cwChoiceBlocks(mode) {
    if (mode === "3p") {
      return ["Commands of a task run in the VM on this computer, which needs KVM. " + CW_NOVM_MORE["3p"], "Cloud tasks are not available in 3P mode.", { href: CUS_HELP_DOC, text: "docs/cowork.md" }];
    }
    return [{ dl: [
      ["Cloud", "Anthropic's cloud VM. It reaches this computer's files and commands through the device link; using the screen, mouse and keyboard also needs the device key in the TPM."],
      ["Local", "The VM on this computer. It needs KVM; without it, tasks can run only in the cloud."],
      ["Which one is it?", "Look at the icon in the header: a laptop marked \"Connected\" is a cloud task linked to this computer; a slashed cloud, \"Only on this computer\", is a local task."],
      ["Switching", "If your organization offers the choice, a cloud / local toggle (Beta) is above the message box of a new task. Otherwise Claude decides: a task with a local folder or Space, Dispatch, or an Auto or Skip-approvals mode the cloud cannot run runs locally; plain chats and tasks run in the cloud. A running task can be moved with \"Continue in cloud...\" or back to this computer."],
      ["Organization admins", "claude.ai Admin settings: Cowork -> \"Cowork in the cloud\" and \"Chat and Cowork unified\" (when on, chat and Cowork are one surface without a separate toggle), and Capabilities -> Remote sessions -> \"Computer access\" and \"Require trusted devices\" (trusted devices = the device key)."]
    ] }].concat(CUS_HELP_LINKS_1P.map(function (l) { return { href: l[1], text: l[0] }; }));
  }

  // Main's reason as a sentence of its own. A helper's line stays as it is.
  function cwSentence(text) {
    var t = String(text || "").trim();
    if (!/^cdb-/.test(t)) t = t.charAt(0).toUpperCase() + t.slice(1);
    return /[.!?]$/.test(t) || !t ? t : t + ".";
  }

  function renderCowork(panel, target) {
    // The sections of the old page are the two outcomes now.
    var to = target && target.section === "cloud" ? { rowTitle: CW_CLOUD } : target && target.section === "local" ? { rowTitle: CW_VM } : target;
    var page = framePage(panel, {
      kind: "cowork", target: to,
      lead: "Cowork runs tasks in Anthropic's cloud or in a virtual machine (VM) on this computer."
    });
    page.footer({ nothing: "This page saves no settings, so there is nothing to reset. System permissions are undone under Manual setup and details." });
    if (!cuStatusApiOk()) {
      page.wait("This build's preload does not expose the Cowork and Computer Use status bridge - reinstall to pick it up.", true);
      return;
    }
    var recheck = page.action("Re-check", function () { page.notice("setup", null); load(null); }, "Run the checks again");
    var running = false, reads = 0, later = null;

    // instead: the command to show in place of the button, after a run found no
    // password window. Until the next Re-check. tell: what a run ended with, said
    // when the rows show it too.
    function load(instead, focus, tell) {
      var mine = ++reads;
      recheck.disabled = true;
      if (!page.sections.length) page.wait("Checking this computer... This can take a few seconds.");
      function over(why) {
        if (mine !== reads || !page.live()) return false;
        recheck.disabled = false;
        page.wait(null);
        if (why) {
          page.sections.slice().forEach(function (s) { s.remove(); });
          page.wait("The status is unavailable: " + why, true);
          if (tell) tell();
        }
        return true;
      }
      api.cuStatusRead().then(function (st) {
        if (!over(failed(st) ? reason(st) : "")) { left(); return; }
        if (failed(st)) return;
        noteDiag(st);
        draw(st, instead);
        if (tell) tell();
        if (focus && (!document.activeElement || document.activeElement === document.body)) recheck.focus({ preventScroll: true });
      }, function (err) { if (!over(errText(err))) left(); });
      // The user went to another page meanwhile: the result is said there.
      function left() { if (tell && !page.live()) tell(); }
    }

    // One change at a time: every button waits for it, and it ends with a read.
    function run(call, done) {
      if (running) return;
      running = true;
      // A read still under way must not draw live buttons over this.
      reads++;
      page.notice("setup", null);
      recheck.disabled = true;
      page.sections.forEach(function (s) {
        Array.prototype.forEach.call(s.node.querySelectorAll(".cdbx-row-aside .cdbx-btn"), function (b) { b.disabled = true; });
      });
      function over(r) {
        running = false;
        later = null;
        var cmd = done(r) || null, tell = later;
        if (tell && !page.live()) { tell(); tell = null; }
        if (tell) page.notice("setup", { title: "Checking this computer again..." });
        load(cmd, true, tell && function () { page.notice("setup", null); tell(); });
      }
      Promise.resolve().then(call).then(over, function (err) { over({ ok: false, code: "error", error: errText(err) }); });
    }
    // n.command: the page has it in place of the button, a toast has to name it.
    function say(n) {
      later = function () {
        if (page.live()) page.notice("setup", n);
        else toast([n.title, n.text].concat(n.items || [], (n.blocks || []).map(function (b) { return typeof b === "string" ? b : b && b.cmd; }),
          n.command ? "Run this in a terminal instead: " + n.command : "").filter(Boolean).join(" "), n.tone === "warn");
      };
    }
    function setUp() {
      run(function () { return api.cuStatusSetup(); }, function (r) {
        var parts = (r && r.parts) || [], lines = parts.map(function (p) { return p.line; }).filter(Boolean);
        var set = parts.filter(function (p) { return p.result === "done" || p.result === "unchanged"; }).length;
        var code = (r && r.code) || "error";
        if (!failed(r)) {
          say({ title: parts.some(function (p) { return p.result === "done"; })
            ? (set > 1 ? "Both permissions are set." : "The permission is set.") : "This was already set.",
            blocks: [foldBox("What the setup reported", [{ li: lines }])] });
          return null;
        }
        if (!set && /^(cancelled|declined|cooldown|busy|nothing-to-do)$/.test(code)) {
          toast("Nothing was changed. " + cwSentence(reason(r)), !/^(cancelled|declined)$/.test(code));
          return null;
        }
        // Cancelled on Plasma, or a wrong password: nothing is wrong with the setup.
        say({ tone: code === "not-authorized" ? "info" : "warn",
          title: code === "unknown" ? "Claude cannot tell whether the setup finished." : set ? "Only one permission is set." :
            code === "failed" ? "The setup is not complete." : "Nothing was changed.",
          text: code === "failed" ? "" : cwSentence(reason(r)) + (code === "unknown" ? " Below is what this computer reports now." : ""),
          items: lines, command: code === "no-agent" ? r.command : null,
          blocks: r.command && code !== "no-agent" ? ["Run this in a terminal instead:", { cmd: r.command }]
            : code === "failed" ? ["For more, run this in a terminal:", { cmd: diagCmd }] : null });
        return code === "no-agent" ? r.command : null;
      });
    }
    function access(name, verb, method) {
      return button(verb + " " + name + " access", "cdbx-btn", function () {
        run(function () { return api[method](); }, function (r) {
          if (!failed(r)) {
            var line = (r.changed ? "Done: " : "No change needed: ") + r.message;
            if (r.note) say({ title: line + ".", text: r.note });
            else later = function () { toast(line); };
          } else if (r && r.command) {
            say({ tone: "warn", title: verb + " " + name + " access did not work.", text: cwSentence(reason(r)),
              blocks: ["Run this in a terminal instead:", { cmd: r.command }] });
          } else {
            toast("Nothing was changed. " + cwSentence(reason(r)), !(r && /^(cancelled|declined|not-authorized)$/.test(r.code)));
          }
          return null;
        });
      });
    }

    function draw(st, instead) {
      // Drawn new from each read.
      page.keep(function () {
        page.sections.slice().forEach(function (s) { s.remove(); });
        drawTop(st, st.setup || {}, instead);
        drawManual(st, st.setup || {});
      });
      if (page.search && page.search.value) page.sync();
    }

    function drawTop(st, s, instead) {
      var sec = page.section({ id: "setup", title: "This computer", count: false });
      var c = (CW_CLOUD_STATES[s.cloud] || CW_LATER).map(withDiag), v = (CW_VM_STATES[s.vm] || CW_LATER).map(withDiag), miss = s.missing || [];
      var cu = { text: "Settings > Extra > Computer Use", kind: "cu" };
      var cloud = sec.row({ title: CW_CLOUD, pill: c, sentence: c[2], links: [cu], keywords: "cloud cowork dispatch device key tpm computer use",
        details: (/^key-/.test(s.cloud) ? cwKeyBlocks(s.key) : [c[3]]).concat("Files and commands of this computer work in cloud tasks without the permission. The screen, mouse and keyboard need it: it lets Claude keep a device key in the TPM, and Anthropic's servers offer them only to a computer with that key.",
          "The same key decides whether chats can be linked to this computer again and whether it can connect to threads.",
          "Computer Use on this desktop and its switches: Settings > Extra > Computer Use.") });
      if (s.cloud === "unreachable" || s.cloud === "rotated" || /^key-/.test(s.cloud)) cloud.control(restartButton());
      var owed = s.restart || {}, mode = st.mode === "3p" ? "3p" : "1p";
      // Access that went away while Claude runs changes nothing before the restart.
      var noVm = /^(action|na)$/.test(v[0]) && !(owed.vm === true && s.vm !== "restart");
      sec.row({ title: CW_VM, pill: v, keywords: "local cowork vm virtual machine kvm vsock qemu ovmf virtiofsd shell commands",
        sentence: (s.vm === "packages" ? "Claude did not find " + miss.join(", ").replace(/, ([^,]*)$/, " and $1") + " when it started." : v[2]) +
          (noVm && mode === "3p" ? " " + CW_NOVM_3P : ""),
        details: [v[3], noVm ? CW_NOVM_MORE[mode] : ""].filter(Boolean) });
      oweRestart(CW_CLOUD, owed.cloud === true);
      oweRestart(CW_VM, owed.vm === true);

      var parts = s.parts || [];
      if (parts.length) {
        var can = s.kind === "button" && !instead && typeof api.cuStatusSetup === "function";
        if (can) {
          sec.row({ title: CW_SETUP, keywords: "tpm kvm permission password enable",
            sentence: parts.length < 2 ? "Claude shows what it allows, then you enter your password once." : s.via === "single"
              ? "You choose what to allow, then enter your password twice, once per permission." : "You choose what to allow, then enter your password once.",
            details: ["Claude asks you first. Then it runs " + (s.via === "single" && parts.length > 1 ? "these commands" : "this command") + ", which you can also run in a terminal:", { cmd: s.command },
              "What it changes and how to undo it: TPM access and VM access (KVM) under Manual setup and details."]
          }).control(button("Set up", "cdbx-btn cdbx-btn-main", setUp));
        } else {
          terminal(sec, CW_SETUP, s.why === "nixos" ? "Add this to your NixOS configuration, then rebuild and restart Claude:"
            : s.why === "container" ? "Run this on the host, not inside this container or sandbox, then restart Claude:"
              : s.why === "appimage" ? "The AppImage cannot change system settings itself. Run this in a terminal, then restart Claude:"
                : "Claude cannot ask for your password here. Run this in a terminal, then restart Claude:",
            parts.map(function (p) { return CW_RISK_LINE[p]; }), instead || s.command,
            parts.length > 1 ? ["Only one of the two, and how to undo them: Manual setup and details below."] : null);
        }
      }
      if (s.group) {
        terminal(sec, "Join the device groups", s.nixos ? "Add this to your NixOS configuration, rebuild, then log in again:" : "Run this, then log out and back in:",
          [], s.group, ["Your account gets the access through the group. It is for your account only, and it stays when you log in remotely."]);
      }
      if (s.nogroup) {
        var other = s.foreign || [];
        if (other.length) terminal(sec, "Check the other rule file", "If you do not need this file, remove it, then press Re-check:", ["A device here has no group you could join, so only our permission rule can help."], other.join("\n"));
        else terminal(sec, "Log in at this computer's screen", "A device here has no group you could join; log in at this computer's screen and set it up there.", [], null);
      }
      if (s.modfail) {
        terminal(sec, "Check the kernel module", "If the kernel was just updated, restart the computer. Otherwise check whether this kernel has the module:", [s.modfail], "modinfo vhost_vsock");
      }
      if (s.modprobe) terminal(sec, "Load the kernel module", "Run this in a terminal, then press Re-check:", [], s.modprobe);
      if (miss.length) {
        var p = s.packages, say1 = "Install " + miss.join(", ") + " with your package manager, then restart Claude.";
        var row = terminal(sec, "Install the VM packages", !p ? say1
          : p.kind === "ostree" ? "Run this in a terminal, then restart the computer:"
            : p.kind === "nixos" ? "In your NixOS configuration, " + p.text + ", then rebuild and restart Claude."
              : "Run this in a terminal, then restart Claude:", [], p && p.kind !== "nixos" ? p.text : null);
        if (!owed.vm && !owed.cloud && !(p && p.kind === "ostree")) row.control(restartButton());
      }
    }
    // A step for the terminal: the sentence says when and what then, the command is
    // below it, always visible.
    function terminal(sec, title, sentence, notes, cmd, details) {
      var row = sec.row({ title: title, sentence: sentence, details: details, keywords: "terminal command" });
      if (notes.length || cmd) row.below(fillBlocks(el("div", "cdbx-foldbody"), notes.concat(cmd ? [{ cmd: cmd }] : [])));
      return row;
    }

    function drawManual(st, s) {
      var rows = st.rows || {}, acts = st.actions || {}, man = s.manual || {};
      var sec = page.section({ id: "manual", title: "Manual setup and details", open: false, count: false });
      sec.sub("What Claude checked");
      CW_CHECKS.forEach(function (c) {
        var r = rows[c[0]] || { status: "unknown", fact: "no answer for this row" };
        var status = CUS_WORD[r.status] ? r.status : "unknown";
        // The VM is not wanted all the time: its word is the fact.
        var vm = c[0] === "vm" && (status === "ok" ? "Running" : status === "na" ? "Not running" : "");
        sec.row({ title: CUS_TITLES[c[0]], pill: [status, vm || CUS_WORD[status]], state: vm ? "" : r.fact, sentence: c[1],
          details: c[0] === "tpm" && s.key ? cwKeyBlocks(s.key) : null });
      });

      sec.sub("Do it by hand, or undo it");
      [["tpm", acts.tpmEnable, acts.tpmDisable, "cuStatusTpmEnable", "cuStatusTpmDisable"],
        ["kvm", acts.kvmEnable, acts.kvmDisable, "cuStatusKvmEnable", "cuStatusKvmDisable"]].forEach(function (x) {
        var a = CW_ACCESS[x[0]], en = x[1], dis = x[2];
        if (!en && !dis) return;
        var row = sec.row({ title: a.title, sentence: a.sentence, keywords: a.keywords, details: cwAccessBlocks(a, en, dis) });
        if (en && en.kind === "pkexec" && !en.disabled && typeof api[x[3]] === "function") row.control(access(a.name, "Enable", x[3]));
        if (dis && dis.kind === "pkexec" && !dis.disabled && typeof api[x[4]] === "function") row.control(access(a.name, "Disable", x[4]));
      });
      sec.row({ title: "Remote login, or no logind", sentence: "If you are not logged in at this screen, join the device groups instead.", keywords: "ssh group usermod tss kvm seat",
        details: ["The rules above help only the active local seat. Add yourself to the groups, then log out and back in. This access is for your account only, and it stays when you log in remotely:",
          { cmd: acts.tssCommand && acts.kvmGroupCommand ? acts.tssCommand + "\n" + acts.kvmGroupCommand : "sudo usermod -aG tss \"$USER\"\nsudo usermod -aG kvm \"$USER\"" },
          "If /dev/vhost-vsock is missing, load its module now:", { cmd: "sudo modprobe vhost_vsock" }] });

      sec.sub("By distribution");
      sec.row({ title: "Packages for the VM", sentence: "The install command for QEMU, UEFI firmware and virtiofsd on each distribution.", keywords: "arch fedora debian ubuntu gentoo rhel rocky alma bazzite aarch64 arm64",
        details: [{ mono: true, dl: [["Arch", "sudo pacman -S --needed qemu-system-x86 edk2-ovmf virtiofsd"], ["Debian, Ubuntu", "sudo apt install qemu-system-x86 ovmf virtiofsd"],
          ["Fedora", "sudo dnf install qemu-system-x86 edk2-ovmf virtiofsd"], ["RHEL 9, Rocky, Alma", "sudo dnf install qemu-kvm edk2-ovmf virtiofsd"],
          ["Gentoo", "sudo emerge --ask app-emulation/qemu app-emulation/virtiofsd"], ["Bazzite, Silverblue, Kinoite", "rpm-ostree install --idempotent --allow-inactive qemu-system-x86 virtiofsd, then reboot"]] },
        "Restart Claude afterwards. Ubuntu 22.04 needs no virtiofsd package. Debian 12 has no usable virtiofsd, so the VM is not available there.",
        "ARM (aarch64) package names: docs/cowork.md."] });
      sec.row({ title: "AppImage, or no password window", sentence: "Without a system install or a polkit agent, run the setup in a terminal.", keywords: "sudo polkit agent terminal",
        details: (man.sudo ? ["With a .deb, .rpm or pacman install but no polkit agent:", { cmd: man.sudo }] : [])
          .concat(man.tpm ? ["With the AppImage, write the rules yourself. TPM:", { cmd: man.tpm }] : [], man.kvm ? ["KVM:", { cmd: man.kvm }] : []) });
      sec.row({ title: "NixOS", sentence: "Turn both permissions on in your NixOS configuration, then rebuild and restart Claude.", keywords: "nix module options",
        details: [man.nixos ? { cmd: man.nixos } : null, "This needs imports = [ claude-desktop-extra.nixosModules.default ];"] });
      sec.row({ title: "Containers and sandboxes", sentence: "Run the setup commands on the host, not inside the container.", keywords: "docker podman flatpak distrobox",
        details: ["Use the AppImage commands above on the host."] });

      sec.sub("More");
      sec.row({ title: "How Cowork chooses where a task runs", keywords: "cloud local toggle admin settings switching",
        sentence: st.mode === "3p" ? "In 3P mode every task runs on this computer." : "Some tasks run in the cloud, others on this computer; the icon in the header shows which.",
        details: cwChoiceBlocks(st.mode) });
      sec.row({ title: "Full report for an issue", sentence: "Prints everything Claude knows about this computer's setup.",
        details: ["Run this in a terminal:", { cmd: diagCmd }] });
    }

    load(null);
  }

  // Extra -> Computer Use: Status (this desktop), then Options (our switches).
  function renderCu(panel, target) {
    var DIAG_LINE = "Full report for an issue: run claude-desktop --diagnose in a terminal.", diagLine = el("p", null, withDiag(DIAG_LINE));
    var page = framePage(panel, {
      kind: "cu", target: target,
      lead: "Computer Use lets Claude see your screen and use your mouse and keyboard.",
      about: [
        "Code sessions and local Cowork tasks use it directly. Cloud Cowork and Dispatch also need this computer's " +
          "device key, see Cowork (Linux).",
        "Your organization can switch Computer Use off or limit it to some apps; then a notice at the top says who " +
          "set it and whom to ask.",
        diagLine
      ]
    });

    // What the status read answered, for rows that need a session fact:
    // watch(fn) calls fn with the latest read now and after every Re-check.
    // glowOn / onGlow: the glow switch's state (null until its read lands),
    // for the drawn-cursor row, which needs the glow.
    var ctx = {
      status: null,
      // Reads the status again, where the status block is there.
      reread: null,
      watchers: [],
      watch: function (fn) { ctx.watchers.push(fn); if (ctx.status) fn(ctx.status); },
      glowOn: null,
      glowWatchers: [],
      onGlow: function (fn) { ctx.glowWatchers.push(fn); if (ctx.glowOn !== null) fn(ctx.glowOn); },
      setGlow: function (on) {
        if (on === ctx.glowOn) return;
        ctx.glowOn = on;
        ctx.glowWatchers.forEach(function (fn) { fn(on); });
      }
    };
    var apiOk = cuStatusApiOk();
    var recheck = apiOk ? page.action("Re-check", null, "Run the checks again") : null;
    var status = page.section({ id: "status", title: "Status" });
    // The wait line and a failed read go above the rows.
    var wait = apiOk ? status.body.appendChild(el("div", "cdbx-cus cdbx-cus-status")) : null;
    var statusRows = cuStatusRows(page, status);
    if (apiOk) {
      ctx.reread = renderCuStatusBlock(wait, statusRows, recheck, function (st) {
        ctx.status = st;
        noteDiag(st);
        diagLine.textContent = withDiag(DIAG_LINE);
        ctx.watchers.forEach(function (fn) { fn(st); });
      });
    } else {
      page.notice("status", { tone: "warn", title: "Status unavailable",
        text: "This build's preload does not expose the Cowork and Computer Use status bridge - reinstall to pick it up." });
    }

    // The background-display row opens its setup page in the whole panel.
    var opts = page.section({ id: "options", title: "Options" });
    var rows = 0;
    CU_ROWS.forEach(function (render) { if (render(opts, panel, ctx)) rows++; });
    if (!rows) opts.remove();
    page.footer({});
  }

  function copyTextWithFallback(text, selectNode) {
    function fallback() {
      try {
        if (selectNode) {
          var r = document.createRange();
          r.selectNodeContents(selectNode);
          var sel = window.getSelection();
          sel.removeAllRanges();
          sel.addRange(r);
        }
      } catch (e) {}
      toast("Selected - press Ctrl+C to copy");
    }
    try {
      if (!navigator.clipboard || typeof navigator.clipboard.writeText !== "function") { fallback(); return; }
      navigator.clipboard.writeText(text).then(function () { toast("Copied"); }, fallback);
    } catch (e) { fallback(); }
  }

  // A copyable command block. There is no other copy button on these pages;
  // the clipboard API can be refused (no focus, permissions), so a failure
  // selects the text instead and says so.
  // name: what the button copies, for a reader who does not see the block.
  function codeBlock(text, name) {
    var wrap = el("div", "cdbx-cubg-code");
    var pre = el("pre", "cdbx-cubg-pre", text);
    var copy = el("button", "cdbx-btn cdbx-cubg-copy", "Copy");
    copy.type = "button";
    copy.setAttribute("aria-label", "Copy " + (name || "the command: " + String(text).split("\n")[0].slice(0, 80)));
    copy.addEventListener("click", function () {
      copyTextWithFallback(text, pre);
    });
    wrap.appendChild(pre);
    wrap.appendChild(copy);
    return wrap;
  }

  // Package names per distro family, for a recipe whose tool is not installed.
  var CUBG_PKGS = {
    Xvfb: "Arch: xorg-server-xvfb - Debian/Ubuntu: xvfb - Fedora/RHEL: xorg-x11-server-Xvfb",
    Xephyr: "Arch: xorg-server-xephyr - Debian/Ubuntu: xserver-xephyr - Fedora: xorg-x11-server-Xephyr",
    wm: "a window manager: xfwm4 or openbox (same package name on Arch, Debian/Ubuntu, Fedora)",
    sway: "sway (Arch, Debian/Ubuntu, Fedora; EPEL on RHEL)",
    x11vnc: "x11vnc (Arch, Debian/Ubuntu, Fedora/EPEL), plus any VNC viewer",
    wayvnc: "wayvnc (Arch, Debian/Ubuntu, Fedora), plus any VNC viewer"
  };

  // The recipes, built for what is installed: the window manager line uses
  // one that is there, the display numbers avoid the ones in use, and a recipe
  // whose tool is missing says which package brings it.
  function cubgRecipes(sec, tools, candidates) {
    tools = tools || {};
    var used = {};
    (candidates || []).forEach(function (c) { if (c.kind === "x11") used[c.display] = true; });
    function freeX(start) {
      for (var n = start; n < start + 50; n++) if (!used[":" + n]) { used[":" + n] = true; return ":" + n; }
      return ":" + start;
    }
    var wm = tools.xfwm4 ? "xfwm4" : tools.openbox ? "openbox" : tools.i3 ? "i3" : "";
    var wmLine = wm || "openbox";
    var xd = freeX(99);
    var ed = freeX(98);

    function recipe(title, note, code, missing) {
      var row = sec.row({ title: title, sentence: note, state: missing.length ? "Not installed" : "",
        details: missing.map(function (m) { return "Install " + CUBG_PKGS[m]; }).concat([{ cmd: code }]) });
      row.node.classList.add("cdbx-cubg-recipe");
    }
    var x11Missing = [];
    if (!tools.Xvfb) x11Missing.push("Xvfb");
    if (!wm) x11Missing.push("wm");
    recipe("Invisible X display (Xvfb + a window manager)",
      "Nothing appears on your screen. The window manager lets Claude switch between windows.",
      "Xvfb " + xd + " -screen 0 1600x900x24 -nolisten tcp &\nDISPLAY=" + xd + " " + wmLine + " &", x11Missing);
    var xeMissing = [];
    if (!tools.Xephyr) xeMissing.push("Xephyr");
    if (!wm) xeMissing.push("wm");
    recipe("Visible X display in a window (Xephyr)",
      "Display 2 as a window on your desktop - handy to watch what Claude does.",
      "Xephyr " + ed + " -screen 1600x900 -no-host-grab &\nDISPLAY=" + ed + " " + wmLine + " &", xeMissing);
    recipe("Invisible Wayland display (headless sway)",
      "Its socket appears as a new wayland-N in this list; choose that one.",
      "env -u WAYLAND_DISPLAY -u DISPLAY WLR_BACKENDS=headless WLR_RENDERER=pixman WLR_LIBINPUT_NO_DEVICES=1 sway &",
      tools.sway ? [] : ["sway"]);
    recipe("Watch an X display (x11vnc)",
      "Then point a VNC viewer at localhost:5900.",
      "x11vnc -display " + xd + " -localhost -nopw -forever &", tools.x11vnc ? [] : ["x11vnc"]);
    recipe("Watch a Wayland display (wayvnc)",
      "Use the socket name from the list above; then point a VNC viewer at localhost:5901.",
      "WAYLAND_DISPLAY=wayland-1 wayvnc 127.0.0.1 5901 &", tools.wayvnc ? [] : ["wayvnc"]);
  }

  // The probe answer as one line: size, outputs, supported or why not, WM.
  function cubgProbeLine(p) {
    if (failed(p)) return "Unavailable: " + reason(p);
    // A full main-side queue says nothing about the display.
    if (p.busy) return "Busy - too many checks at once; press Refresh";
    if (p.running === false) return "Not running - " + String(p.reason || "no answer").replace(/^not running:\s*/, "");
    if (p.running === null) return "Cannot check - " + (p.reason || "unknown");
    var parts = [];
    if (p.size) parts.push(p.size.width + "x" + p.size.height);
    var outs = (p.screens || []).length;
    parts.push(outs + " output" + (outs === 1 ? "" : "s"));
    parts.push(p.supported ? "supported" : "not supported: " + (p.reason || "unknown"));
    if (p.wm && p.wm.present === true) parts.push("window manager: " + (p.wm.name || "yes"));
    else if (p.wm && p.wm.present === false) parts.push("no window manager");
    if (typeof p.windows === "number") parts.push(p.windows + " window" + (p.windows === 1 ? "" : "s"));
    return parts.join(", ");
  }

  function cubgRestrictions(host, p) {
    var list = (p && p.restrictions) || [];
    if (!list.length) return;
    var ul = el("ul", "cdbx-cubg-restr");
    list.forEach(function (r) { ul.appendChild(el("li", null, r.text)); });
    host.appendChild(ul);
  }

  function cubgImage(host, dataUrl, alt) {
    if (!dataUrl || !/^data:image\/(jpeg|png);base64,/.test(dataUrl)) return;
    var img = el("img", "cdbx-cubg-img");
    img.alt = alt;
    img.src = dataUrl;
    host.appendChild(img);
  }

  // The setup page, drawn into the Computer Use panel itself; Back redraws
  // that page. Every block fills in from its own async call, so
  // one slow probe never holds up the rest.
  function renderCuBackground(panel) {
    var page = framePage(panel, {
      kind: "cu", search: false, title: "Computer Use on a background display", badge: "Experimental",
      lead: "Claude works on a second, separate display, so you can keep using your mouse and windows.",
      about: [
        "Display 1 is your desktop, where you chat with Claude and keep working. Display 2 is a separate display " +
          "that Claude clicks, types and takes screenshots on, so it never moves your mouse or steals your focus.",
        "You start display 2 yourself (recipes below) and stop it when you are done; this page only chooses it."
      ]
    });
    page.action("Back", function () { renderCu(panel); }, "Back to Computer Use").classList.add("cdbx-cubg-back");
    if (!cubgApiOk()) {
      page.notice("status", { tone: "warn", title: "Unavailable",
        text: "This build's preload does not expose the background display bridge - reinstall to pick it up." });
      page.footer({ own: true });
      return;
    }
    page.wait("Reading the configuration...");
    api.cuBackgroundRead().then(function (st) {
      if (!page.live()) return;
      if (failed(st)) {
        page.wait("The configuration is unavailable: " + reason(st), true);
        page.footer({ own: true });
        return;
      }
      page.wait(null);
      drawCuBackground(panel, page, st);
    }, function (err) {
      page.wait("The configuration is unavailable: " + errText(err), true);
      page.footer({ own: true });
    });
  }

  function drawCuBackground(panel, page, st) {
    var locked = !!st.lockedByJsonc;
    var cfg = st.config;
    var TITLE = "Computer Use on a background display";
    // Only while this page is open: the answer to a click can come after Back.
    function redraw() {
      if (!page.live()) return;
      if (paneLost()) openAt("cu");
      else renderCuBackground(panel);
    }
    function save(arg, okText) {
      return api.cuBackgroundSet(arg).then(function (r) {
        if (failed(r)) { toast("Could not save: " + reason(r), true); return; }
        // The env map a settings file carried belongs to one display; the main
        // side drops it when the display changes and says so.
        toast(okText + (r.envDropped ? " - the env map in the settings file was for the previous display and was removed" : ""));
        redraw();
      }, function (err) {
        toast("Could not save: " + errText(err), true);
      });
    }

    if (locked) {
      page.notice("locked", { title: "Set in claude-desktop-extra.jsonc - read-only here",
        text: "The hand-edited file wins over this page. Edit computerUseBackgroundDisplay there to change it; " +
          "previews and Test still work." });
    }
    // The .jsonc could not be read at all: the setting comes from the .json.
    if (st.note) page.notice("filenote", { tone: "warn", title: "Settings file", text: st.note });
    // A KDE session that chose its executor at startup needs a restart for a
    // change made here (or with the switch) to take effect.
    var owed = cubgRestartOwed(!!st.enabled, st);
    oweRestart(TITLE, owed);

    // --- status of the configured display ---------------------------------
    var status = page.section({ id: "cubg-status", title: "Status", count: false });
    var row = status.row({
      title: cfg ? cubgName(cfg.kind, cfg.display) : "No display chosen",
      sentence: "While the switch is on, Computer Use works only on this display.",
      caution: "If it is not running, every Computer Use action is refused.",
      details: ["It never falls back to your desktop. Turn the switch off to use your desktop again.", cubgApplies(st),
        cubgKwin(st) ? "This KDE session chose its Computer Use mode when the app started, so the switch takes effect " +
          "after a restart. Until then Computer Use keeps the mode it started with, or refuses with a restart hint." : ""]
    });
    var stLine = row.below(el("div", "cdbx-one cdbx-cubg-status"));
    var testOut = row.below(el("div", "cdbx-cubg-testout"));
    var test = row.control(button("Test", "cdbx-btn cdbx-cubg-test"));
    test.disabled = !cfg;
    test.title = cfg ? "Take a screenshot and move the pointer on " + cfg.display : "Choose a display first";
    row.control(button("Refresh", "cdbx-btn cdbx-cubg-refresh", redraw));
    if (st.enabled && !locked) {
      var off = row.control(button("Turn off", "cdbx-btn", function () {
        off.disabled = true;
        save({ enabled: false }, "Background display off - " + (cubgKwin(st)
          ? "restart the app for it to take effect on this KDE session" : "applies from the next Computer Use start"));
      }));
    }

    var sw = st.enabled ? "On" : "Off";
    function warn(on) { stLine.style.color = on ? "var(--cdbx-amber)" : ""; stLine.classList.toggle("cdbx-warn", !!on); }
    if (st.enabled && st.valid === false) {
      stLine.textContent = "On, but the setting is invalid: " + st.error + " - Computer Use refuses to act until it is fixed or switched off.";
      warn(true);
    } else if (!cfg) {
      stLine.textContent = sw + " - choose a display below.";
    } else {
      stLine.textContent = sw + " - checking " + cfg.display + "...";
      api.cuBackgroundProbe(cfg.kind, cfg.display).then(function (p) {
        var running = !failed(p) && p.running === true;
        stLine.textContent = sw + " - " + (running ? (p.supported ? "running" : "running but not supported") : "not running") +
          ": " + cubgProbeLine(p) + (st.enabled && !(running && p.supported) ? ". Computer Use refuses to act until it runs." : "");
        warn(st.enabled && !(running && p.supported));
      }, function (err) {
        stLine.textContent = sw + " - could not check: " + errText(err);
      });
    }

    test.addEventListener("click", function () {
      test.disabled = true;
      clear(testOut);
      testOut.appendChild(el("div", "cdbx-one", "Testing " + cfg.display + "..."));
      api.cuBackgroundTest().then(function (r) {
        test.disabled = false;
        clear(testOut);
        if (!r || !Array.isArray(r.steps)) {
          testOut.appendChild(el("div", "cdbx-error", "Test failed: " + reason(r)));
          return;
        }
        var ul = el("ul", "cdbx-cubg-steps");
        r.steps.forEach(function (s) {
          ul.appendChild(el("li", s.ok ? null : "cdbx-warn",
            (s.ok ? "ok   " : "FAIL ") + s.name + " (" + s.ms + " ms)" + (s.detail ? " - " + s.detail : "")));
        });
        testOut.appendChild(el("div", r.ok ? "cdbx-one" : "cdbx-one cdbx-warn",
          r.ok ? "Test passed - Computer Use can work on " + r.display + "." : "Test failed: " + reason(r)));
        testOut.appendChild(ul);
        cubgImage(testOut, r.dataUrl, "Screenshot of " + r.display);
      }, function (err) {
        test.disabled = false;
        clear(testOut);
        testOut.appendChild(el("div", "cdbx-error", "Test failed: " + errText(err)));
      });
    });

    // --- the displays on this machine --------------------------------------
    var list = page.section({ id: "cubg-displays", title: "Displays" });
    var listNote = list.body.appendChild(el("div", "cdbx-empty", "Looking for displays..."));

    // --- recipes ------------------------------------------------------------
    var recipes = page.section({ id: "cubg-start", title: "Start display 2" });
    page.footer({ own: true, files: locked && st.path
      ? [{ label: "Your own overrides", name: cfgLocation(st.path), path: st.path }] : [] });

    api.cuBackgroundCandidates().then(function (cr) {
      if (failed(cr)) {
        listNote.className = "cdbx-error";
        listNote.textContent = "Could not list displays: " + reason(cr);
        return;
      }
      var cands = cr.candidates || [];
      var others = cands.filter(function (c) { return !c.own; });
      if (others.length) listNote.remove();
      else listNote.textContent = "No second display found. Start one with a recipe below, then Refresh.";
      cands.forEach(candidateRow);
      api.cuBackgroundTools().then(function (tr) {
        cubgRecipes(recipes, failed(tr) ? {} : tr.tools, cands);
      }, function () { cubgRecipes(recipes, {}, cands); });
    }, function (err) {
      listNote.className = "cdbx-error";
      listNote.textContent = "Could not list displays: " + errText(err);
    });

    // Candidate probes, two at a time: each one runs up to five bridge
    // children, and a machine with many displays must not overflow the main
    // side's queue on page open (that would read as "busy" everywhere).
    var probeQueue = [];
    var probing = 0;
    function probeLimited(kind, display) {
      return new Promise(function (resolve, reject) {
        probeQueue.push(function () {
          probing++;
          api.cuBackgroundProbe(kind, display).then(function (v) { probing--; resolve(v); pump(); },
            function (e) { probing--; reject(e); pump(); });
        });
        pump();
      });
    }
    function pump() {
      while (probing < 2 && probeQueue.length) probeQueue.shift()();
    }

    function candidateRow(c) {
      var chosen = cfg && cfg.kind === c.kind && cfg.display === c.display;
      var line = list.row({ title: (c.own ? "Display 1 - your desktop (" + c.display + ")" : cubgName(c.kind, c.display)) +
        (chosen ? " - chosen" : "") });
      line.node.classList.add("cdbx-cubg-cand");
      line.node.setAttribute("data-display", c.display);
      if (c.own || !c.selectable) {
        line.node.classList.add("cdbx-cubg-own");
        line.setSentence("Where you chat and work - never used as display 2.");
        return;
      }
      var prev = line.control(button("Show preview", "cdbx-btn cdbx-cubg-preview"));
      var pick = line.control(button(chosen ? "Chosen" : "Select", "cdbx-btn cdbx-cubg-select"));
      pick.disabled = locked || chosen;
      if (locked) pick.title = "Set in claude-desktop-extra.jsonc - edit that file to change it";
      var extra = line.below(el("div", "cdbx-cubg-extra"));
      var shot = line.below(el("div", "cdbx-cubg-shot"));

      line.setSentence("Checking...");
      probeLimited(c.kind, c.display).then(function (p) {
        line.setSentence(cubgProbeLine(p));
        if (!failed(p) && p.running === true && p.supported === false) {
          line.setState("Not supported", true);
          pick.disabled = true;
          pick.title = p.reason || "not supported";
        }
        if (!failed(p) && p.running === true) cubgRestrictions(extra, p);
      }, function (err) {
        line.setSentence("Could not check: " + errText(err));
      });

      // On demand only: a screenshot of every display on open would be a
      // burst of captures nobody asked for.
      prev.addEventListener("click", function () {
        prev.disabled = true;
        clear(shot);
        shot.appendChild(el("div", "cdbx-one", "Taking a screenshot..."));
        api.cuBackgroundThumbnail(c.kind, c.display).then(function (t) {
          prev.disabled = false;
          prev.textContent = "Refresh preview";
          clear(shot);
          if (failed(t)) { shot.appendChild(el("div", "cdbx-one cdbx-warn", "No preview: " + reason(t))); return; }
          cubgImage(shot, t.dataUrl, "Preview of " + c.display);
        }, function (err) {
          prev.disabled = false;
          clear(shot);
          shot.appendChild(el("div", "cdbx-one cdbx-warn", "No preview: " + errText(err)));
        });
      });

      pick.addEventListener("click", function () {
        if (pick.disabled) return;
        pick.disabled = true;
        save({ enabled: true, kind: c.kind, display: c.display },
          c.display + " chosen and switched on - " + (cubgKwin(st)
            ? "restart the app for it to take effect on this KDE session" : "applies from the next Computer Use start"));
      });
    }
  }

  function renderAllowNonAnthropicModelsRow(sec) {
    return sec.toggle({
      title: "Allow non-Anthropic models",
      sentence: "Keeps models such as DeepSeek, Qwen, GLM or Kimi in the model list of your own gateway.",
      tags: ["3P mode only"],
      details: ["Claude normally drops models from the list whose name does not look like Anthropic's. This works only in third-party (3P) mode, and has to be switched on while the app runs in 3P mode."],
      keywords: "gpt-oss model IDs filter gateway Claude-3p default model fallback third-party inference",
      ariaLabel: "allow non-Anthropic models from a third-party gateway in the model list",
      read: "allowNonAnthropicModelsRead",
      write: "allowNonAnthropicModelsSet",
      // Opt-in: only an explicit true is on, so a shape we do not understand
      // renders as off rather than claiming a feature that is not running.
      isOn: function (res) { return res.enabled === true; },
      // res.activeNow is what the running app was started with - the switch and
      // it differ for exactly as long as a restart is owed.
      restartOwed: function (on, res) { return on !== (res.activeNow === true); },
      writeArg: function (next) { return next; },
      // r.pendingRestart is the main side's answer; only an explicit false (the
      // switch is back where the running app started) drops the restart wording.
      toast: function (next, r) {
        var label = next ? "Non-Anthropic models allowed" : "Non-Anthropic models blocked again";
        return r && r.pendingRestart === false
          ? label + " - no restart needed"
          : label + " - restart Claude Desktop to apply";
      },
      errorPrefix: "Could not change the non-Anthropic model setting: "
    });
  }

  // --- Code: explicit additional authors, scoped to a GitHub server ---------
  function renderAutoFixAuthorRow(sec) {
    if (!api || typeof api.autoFixAuthorRead !== "function" || typeof api.autoFixAuthorSet !== "function") return;
    var row = sec.row({
      title: "Trusted Auto-fix PR authors",
      sentence: "Lets Auto-fix also work on pull requests opened by the people or bots you list.",
      details: ["An empty list means only the GitHub user signed in to gh counts. Write one host/login per line, for example github.com/my-app[bot]. The list does not switch Auto-fix on, and a change applies to future attempts."],
      keywords: "binding discovery branch model-requested authentication PR scope origin age consent race " +
        "checks URLs wildcards GitHub App does not enable Auto-fix bot trust"
    });
    var busy = false, locked = true;
    var ed = row.editor({
      label: "Trusted authors, one host/login per line", rows: 4, save: "Save trusted authors",
      placeholder: "github.com/my-app[bot]",
      onSave: function (value, done) {
        if (busy || locked) return;
        var entries = value.split(/\r?\n/).map(function (s) { return s.trim(); }).filter(Boolean);
        busy = true; ed.input.disabled = true; ed.say("Saving...");
        function broke(why) {
          busy = false; done(); ed.input.disabled = false;
          ed.say("Could not save trusted authors: " + why);
        }
        api.autoFixAuthorSet(entries).then(function (res) {
          if (failed(res)) { broke(reason(res)); return; }
          busy = false; ed.say(""); show(res);
          toast("Trusted Auto-fix authors saved");
        }, function (e) { broke(String(e)); });
      }
    });
    ed.input.id = "cdbx-autofix-authors";
    ed.input.maxLength = 18000;
    ed.input.spellcheck = false;
    ed.input.disabled = ed.save.disabled = true;
    function show(res) {
      if (failed(res) || !Array.isArray(res.entries)) { row.setState("Unavailable: " + reason(res)); return; }
      locked = !!res.lockedByJsonc;
      ed.input.value = res.entries.join("\n");
      ed.input.disabled = ed.save.disabled = locked;
      var n = res.entries.length;
      row.setState(res.warning || (n ? n + " author" + (n === 1 ? "" : "s") : "None"));
      row.lock(locked);
    }
    api.autoFixAuthorRead().then(show, function (e) { row.setState("Unavailable: " + String(e)); });
    return row;
  }

  // --- Code: text added to every new Code session's system prompt -----------
  // An editor whose empty state is upstream's behavior, like the trusted
  // authors above: nothing to switch on, clearing the text turns it off.
  function renderCodeInstructionsRow(sec) {
    if (!api || typeof api.codeInstructionsRead !== "function" || typeof api.codeInstructionsSet !== "function") return;
    var row = sec.row({
      title: "Code session instructions",
      sentence: "Your own instructions for Claude, added to every new Code session.",
      details: ["The text goes into the system prompt after Anthropic's own and before your organization's instructions. Sessions that are already open and side chats do not get it. The limit is 50,000 characters. Empty means sessions stay as Anthropic ships them."],
      keywords: "system prompt append custom instructions claude code session persona rules"
    });
    var busy = false, locked = true;
    var ed = row.editor({
      label: "Instructions for Claude in Code sessions", rows: 6, save: "Save instructions",
      placeholder: "Answer in Portuguese. Run the tests before you say a change works.",
      onSave: function (value, done) {
        if (busy || locked) return;
        busy = true; ed.input.disabled = true; ed.say("Saving...");
        function broke(why) {
          busy = false; done(); ed.input.disabled = false;
          ed.say("Could not save the instructions: " + why);
        }
        api.codeInstructionsSet(value).then(function (res) {
          if (failed(res)) { broke(reason(res)); return; }
          busy = false; ed.say(""); show(res);
          toast(res.text ? "Code session instructions saved" : "Code session instructions cleared");
        }, function (e) { broke(String(e)); });
      }
    });
    ed.input.id = "cdbx-code-instructions";
    ed.input.classList.add("cdbx-area-tall");
    ed.input.maxLength = 500000;
    ed.input.spellcheck = false;
    ed.input.disabled = ed.save.disabled = true;
    function show(res) {
      if (failed(res) || typeof res.text !== "string") { row.setState("Unavailable: " + reason(res)); return; }
      locked = !!res.lockedByJsonc;
      var max = typeof res.max === "number" && res.max > 0 ? res.max : 0;
      if (max) ed.input.maxLength = max;
      ed.input.value = res.text;
      ed.input.disabled = ed.save.disabled = locked;
      var fact = res.text.trim() ? "On - " + res.text.length + " characters" : "Off";
      if (max && max !== 50000) fact += " (limit " + max + ")";
      row.setState(res.warning || fact);
      row.lock(locked);
    }
    api.codeInstructionsRead().then(show, function (e) { row.setState("Unavailable: " + String(e)); });
    return row;
  }

  // --- sessions: how much of a big Code session the app loads ---------------
  // Ours, opt-in, and the other kind of row from Files quick open: NOT live. The
  // limits are handed to Anthropic's session manager when it is constructed at
  // startup, so a saved change applies on the next start. The read response
  // carries what the RUNNING app was started with (activeNow / activeMainMiB /
  // activeSubagentMiB) next to the saved value, so the row can say "after a
  // restart" for exactly as long as that is true, and stop saying it once the
  // app has been restarted. The numbers themselves stay hand-edited in the
  // .jsonc; this row only shows them.
  function renderTranscriptLimitsRow(sec) {
    return sec.toggle({
      title: "Load large sessions in full",
      sentence: "Shows very large sessions completely; this uses more memory and time.",
      details: ["Without it Claude hides the older part of a very large session. On loads up to 256 MiB for the session and 192 MiB for its sub-agents. Off keeps Anthropic's limits."],
      keywords: "too large to load in full 50 MiB 32 MiB 256 MiB 192 MiB subagents browser screenshots claude-desktop-extra.jsonc memory transcript",
      ariaLabel: "load large Code sessions in full",
      read: "transcriptLimitsRead",
      write: "transcriptLimitsSet",
      isOn: function (res) { return res.enabled === true; },
      // Sizes set by hand in the .jsonc; the standard ones are in Details.
      state: function (on, res) {
        return on && (res.mainMiB !== 256 || res.subagentMiB !== 192)
          ? res.mainMiB + " MiB main, " + res.subagentMiB + " MiB subagents" : "";
      },
      // res.activeNow is what the running app was started with - the switch and
      // it differ for exactly as long as a restart is owed.
      restartOwed: function (on, res) {
        return on !== (res.activeNow === true) ||
          (on && (res.mainMiB !== res.activeMainMiB || res.subagentMiB !== res.activeSubagentMiB));
      },
      writeArg: function (next) { return next; },
      // r.pendingRestart is the main side's answer; only an explicit false (the
      // switch is back where the running app started) drops the restart wording.
      toast: function (next, r) {
        var label = next ? "Large sessions on" : "Large sessions off";
        return r && r.pendingRestart === false
          ? label + " - no restart needed"
          : label + " - restart Claude Desktop to apply";
      },
      errorPrefix: "Could not change large-session loading: "
    });
  }

  // --- window: the three window modes ---------------------------------------
  // Two switches, three mutually exclusive outcomes, resolved by the main side
  // as: native titlebar > no window controls > integrated titlebar (default).
  // So the two rows below cannot be read in isolation - a user who sets both
  // would otherwise be left guessing which one the window actually got. The
  // "Hide window controls" row therefore states when the native titlebar has
  // taken it over, and linkWindowRows() keeps that statement true while the
  // page is open. The page NEVER writes the other key to force the issue: the
  // resolution is the window patch's job, this is only the report of it.
  //
  // Both rows are ours, opt-in, and the ONLY rows in this panel that do NOT
  // apply live: frame and controls overlay are decided when the BrowserWindow
  // is constructed, and Electron 44 has no way back - setHasShadow(false) works
  // on a live window, but setTitleBarOverlay(false) throws and there is no
  // setFrame at all. So every note and every toast here says "restart", none
  // of them pretends otherwise, and the page names the row in its restart notice
  // while its flip is still owed.

  // What the native titlebar pref last read as, and the read response of each
  // row - kept because the cross-row override below outlives the moment
  // the row hands a response over. null means "not known yet", which is
  // why state() below stays neutral until it is: a state line must not claim
  // an override it has not seen.
  var windowNative = null;
  var windowNativeRes = null;

  // "Is the native titlebar what the window gets?" - which is the saved value
  // OR a launcher flag forcing it, because a flag overrides the other row just
  // as thoroughly as the saved setting does. Only the other row's state line
  // asks this; the native switch itself keeps showing what is saved.
  function nativeInForce() {
    if (windowNativeRes && windowNativeRes.envForced === true) return true;
    return windowNative === true;
  }

  function renderWindowControlsRow(sec) {
    return sec.toggle({
      title: "Hide window controls",
      sentence: "Removes the window's frame and buttons; you then move and close it through your window manager.",
      details: ["This also removes the shadow and the thin border that some window managers (XFCE, i3, Awesome) leave around the window. If Native titlebar is on as well, Native titlebar wins."],
      keywords: "frameless 4px border xfwm4 xfce i3 awesome overlay shadow Alt+F4 integrated titlebar",
      ariaLabel: "open the main window frameless, without window-control buttons or a shadow",
      read: "windowControlsRead",
      write: "windowControlsSet",
      // Opt-in: only an explicit true is on, so a shape we do not understand
      // renders as off rather than claiming a feature that is not running.
      isOn: function (res) { return res.enabled === true; },
      // What the window really got, when that is not what the switch says: the
      // native titlebar, or a launcher flag / env var, decides this run.
      state: function (on, res) {
        if (nativeInForce()) return "overridden by the native titlebar";
        return res.envForced === true ? "forced on for this run by a launcher flag" : "";
      },
      restartOwed: windowRestartOwed,
      writeArg: function (next) { return next; },
      toast: function (next) {
        return next
          ? "Window controls hidden - restart Claude Desktop to open the window frameless"
          : "Window controls back - restart Claude Desktop to get the titlebar back";
      },
      errorPrefix: "Could not change the window controls: "
    });
  }

  // The main window's see-through mode. The switch is constructor-only
  // (transparent cannot be flipped on a built window), so it says "restart" and,
  // while a flip is still owed, carries "Restart now" next to the switch. The transparency slider below it is live:
  // windowTransparencyLevelPreview re-styles the window while it is dragged,
  // windowTransparencyLevelSet saves windowTransparencyLevel when it is
  // released. Blur is the compositor's job.
  function renderWindowTransparencyRow(sec) {
    var slider = null;

    var row = sec.toggle({
      title: "Transparent window",
      sentence: "Lets your desktop show through the window, which then has no buttons or shadow.",
      details: ["It covers the main window and its pop-out windows. If your compositor blurs what is behind a window, you see the blur. It works only without Native titlebar. The slider changes the window at once; the switch needs a restart."],
      keywords: "Hyprland KWin blur compositor X11 black sidebar chat area Alt+F4 resize edge opacity transparency",
      ariaLabel: "make the main window transparent",
      read: "windowTransparencyRead",
      write: "windowTransparencySet",
      isOn: function (res) {
        if (slider) slider.load(res);
        return res.enabled === true;
      },
      state: function (on, res) {
        if (res.envForced === true) return "decided for this run by CLAUDE_WINDOW_TRANSPARENCY";
        // The native titlebar won when this window was built, so a restart
        // alone would not apply it.
        return on && res.nativeTitlebar === true ? "inactive while the native titlebar is on" : "";
      },
      // The window-mode test, minus an "on" the native titlebar blocks - a
      // restart would not close that gap either.
      restartOwed: function (on, res) {
        return windowRestartOwed(on, res) && !(on && res.nativeTitlebar === true);
      },
      writeArg: function (next) { return next; },
      toast: function (next) {
        return next
          ? "Transparent window on - restart Claude Desktop to apply it"
          : "Transparent window off - restart Claude Desktop to get the opaque window back";
      },
      errorPrefix: "Could not change the transparent window: "
    });
    if (row && typeof api.windowTransparencyLevelPreview === "function" &&
        typeof api.windowTransparencyLevelSet === "function") {
      slider = renderTransparencySlider(row.row.main);
    }
    return row;
  }

  // The transparency slider of the Transparent window row: 0-90 % in steps of
  // 5, higher = more see-through. `input` previews (throttled to one call in
  // flight plus the latest value), `change` saves. Disabled, with the reason,
  // while the .jsonc or an env variable decides the value (named as read, so a
  // legacy windowOpacity / CLAUDE_WINDOW_OPACITY is named as such). Built
  // disabled; load() fills it in from the row's read response.
  function renderTransparencySlider(main) {
    var wrap = el("div", "cdbx-range");
    var input = el("input", "cdbx-range-input");
    input.type = "range";
    input.min = "0";
    input.max = "90";
    input.step = "5";
    input.value = "20";
    input.disabled = true;
    input.setAttribute("aria-label", "transparent window transparency");
    var value = el("span", "cdbx-range-val", "20%");
    wrap.appendChild(el("span", "cdbx-range-label", "Transparency"));
    wrap.appendChild(input);
    wrap.appendChild(value);
    main.appendChild(wrap);
    var hint = el("div", "cdbx-one cdbx-range-hint", "");
    main.appendChild(hint);

    var res = null, lock = null;
    var saved = 0.2;
    var inFlight = false;
    var queued = null;

    function pct(l) { return Math.round(l * 100); }
    function show(l) { value.textContent = pct(l) + "%"; }
    function current() { return Math.round(Number(input.value)) / 100; }
    function live() { return !!res && res.active === true; }
    function idleHint() {
      return live() ? "Applies live" : "Saved now - applies once the transparent window is active";
    }

    // One preview in flight at a time; while it runs, only the newest value is
    // kept, so a fast drag costs a handful of restyles, not one per pixel.
    function preview(l) {
      if (!live()) return;
      if (inFlight) { queued = l; return; }
      inFlight = true;
      api.windowTransparencyLevelPreview(l).then(done, done);
      function done() {
        inFlight = false;
        if (queued !== null) { var q = queued; queued = null; preview(q); }
      }
    }

    input.addEventListener("input", function () {
      var l = current();
      show(l);
      preview(l);
    });
    input.addEventListener("change", function () {
      var l = current();
      queued = null;
      api.windowTransparencyLevelSet(l).then(function (r) {
        if (failed(r)) {
          input.value = String(pct(saved));
          show(saved);
          preview(saved);
          toast("Could not change the transparency: " + reason(r), true);
          return;
        }
        saved = typeof r.level === "number" ? r.level : l;
        if (res) res.level = saved;
        input.value = String(pct(saved));
        show(saved);
        hint.textContent = idleHint();
        if (!live()) toast("Transparency " + pct(saved) + "% saved - it applies once the transparent window is active");
      }, function (err) {
        input.value = String(pct(saved));
        show(saved);
        toast("Could not change the transparency: " + (err && err.message ? err.message : String(err)), true);
      });
    });

    return {
      load: function (r) {
        res = r;
        if (typeof r.level === "number" && isFinite(r.level)) saved = r.level;
        input.value = String(pct(saved));
        show(saved);
        var envName = typeof r.levelSetBy === "string" && /^CLAUDE_/.test(r.levelSetBy)
          ? r.levelSetBy : "CLAUDE_WINDOW_TRANSPARENCY_LEVEL";
        var keyName = typeof r.levelSetBy === "string" && /^window/.test(r.levelSetBy)
          ? r.levelSetBy : "windowTransparencyLevel";
        var why = r.levelEnvForced === true
          ? "Set by " + envName + " - unset it to change this here"
          : (r.levelLocked === true ? "Set by " + keyName + " in claude-desktop-extra.jsonc" : "");
        input.disabled = !!why;
        input.title = why;
        if (lock) lock.remove();
        lock = why && r.levelEnvForced !== true ? main.appendChild(lockLine()) : null;
        // The older setting has another name than the one people look for.
        hint.textContent = !lock ? why || idleHint() : keyName === "windowTransparencyLevel" ? "" : "The key there is " + keyName + ".";
      }
    };
  }

  // The mode that hands the whole titlebar back to the window manager. It wins
  // over the row above, which is why its own state() says nothing about what
  // happens when it is off - that is the other row's line to write.
  function renderNativeTitlebarRow(sec) {
    return sec.toggle({
      title: "Native titlebar",
      sentence: "Uses your system's own window frame and title bar instead of the app's.",
      details: ["The system's bar is added above the app's own header, so you see two bars. It wins over Hide window controls and switches Transparent window off."],
      keywords: "integrated titlebar xfwm4 xfce i3 awesome 4px border frameless window manager right-click menu",
      ariaLabel: "use the system window frame instead of this app's integrated titlebar",
      read: "nativeTitlebarRead",
      write: "nativeTitlebarSet",
      // Opt-in, and the value the row above reports its override from - so it is
      // recorded here, where it is first known. The whole response is kept for
      // nativeInForce()'s envForced half.
      isOn: function (res) {
        windowNativeRes = res;
        windowNative = res.enabled === true;
        return windowNative;
      },
      state: function (on, res) {
        return res.envForced === true ? "forced on for this run by a launcher flag" : "";
      },
      restartOwed: windowRestartOwed,
      writeArg: function (next) { return next; },
      toast: function (next) {
        return next
          ? "Native titlebar on - restart Claude Desktop to get the system window frame"
          : "Native titlebar off - restart Claude Desktop to get the integrated titlebar back";
      },
      errorPrefix: "Could not change the native titlebar: "
    });
  }

  // restartOwed for the window-mode rows, whose read reports `active` - what
  // this window was built with. Not owed when nothing had been built yet
  // (active not a boolean), nor when a launcher flag / env var decides every
  // run anyway: a restart cannot close that gap, so offering one would be a
  // false promise.
  function windowRestartOwed(on, res) {
    return !!res && typeof res.active === "boolean" && res.envForced !== true && on !== res.active;
  }

  // The "Restart now" button of the page header: app.relaunch() through the bridge, and the button back
  // with a toast when that fails.
  function restartButton() {
    var restart = el("button", "cdbx-btn", "Restart now");
    restart.type = "button";
    restart.title = ON_WINDOWS ? "Closes Claude and opens it again"
      : "Relaunches the app directly, skipping your desktop launcher's systemd scope " +
        "and environment - quitting and reopening from the launcher is the cleanest way";
    restart.addEventListener("click", function () {
      restart.disabled = true;
      restart.textContent = "Restarting...";
      api.appRelaunch().then(function (res) {
        if (failed(res)) {
          restart.disabled = false;
          restart.textContent = "Restart now";
          toast("Could not restart: " + reason(res), true);
        }
      }, function (err) {
        restart.disabled = false;
        restart.textContent = "Restart now";
        toast("Could not restart: " + (err && err.message ? err.message : String(err)), true);
      });
    });
    return restart;
  }

  // The cross-row wiring for the Window group: a saved native titlebar overrides
  // the row above it, which neither row can say alone. Nothing here writes a pref:
  // the window patch resolves the three modes, this only reports it.
  function linkWindowRows(rows) {
    var native = null;
    var controls = null;
    rows.forEach(function (row) {
      if (row.spec.read === "nativeTitlebarRead") native = row;
      if (row.spec.read === "windowControlsRead") controls = row;
    });
    if (!controls) return;

    // Held for a SAVED native titlebar, not for a forced one. A saved native is
    // something the user can undo right here, so blocking a write that would
    // change nothing is a kindness; a launcher flag is not, and taking the
    // switch away then would leave no way to set the saved value up for a
    // launch without the flag. The row's state() tells the truth either way.
    // Keyed, because hold() draws and draw() calls onState again.
    var shown = null;
    function sync() {
      var text = "";
      if (windowNative === true) {
        text = controls.isOn() ? "On, but the native titlebar overrides it" : "Off - overridden by the native titlebar";
      }
      var key = text + "|" + nativeInForce() + "|" + controls.isOn();
      if (key === shown) return;
      shown = key;
      controls.hold(text);
    }
    controls.onState = sync;
    if (native) {
      native.onState = function (on) { windowNative = on; sync(); };
    } else if (api && typeof api.nativeTitlebarRead === "function") {
      // The native row may be absent on a partially updated install (older
      // preload, newer page) - then this read is the only source.
      api.nativeTitlebarRead().then(function (res) {
        if (failed(res)) return;
        windowNativeRes = res;
        windowNative = res.enabled === true;
        sync();
      }, function () {});
    }
  }

  // --- tray: always the white glyph -----------------------------------------
  // Off by default, which keeps upstream's own choice. Linux only, like the
  // whole Community panel (not in WINDOWS_NAV).
  function renderTrayIconRow(sec) {
    return sec.toggle({
      title: "Always use the white tray icon",
      sentence: "Keeps the tray icon white instead of changing it with the theme.",
      details: ["Useful when your panel is dark while the theme is light. Off follows the theme, like the stock app."],
      keywords: "tray glyph dark light panel color scheme black icon GNOME",
      ariaLabel: "always show the white tray icon",
      read: "trayIconRead",
      write: "trayIconSet",
      // Opt-in: only an explicit true is on.
      isOn: function (res) { return res.enabled === true; },
      writeArg: function (next) { return next; },
      toast: function (next) {
        return next
          ? "Tray icon is now always white"
          : "Tray icon follows the theme again";
      },
      errorPrefix: "Could not change the tray icon: "
    });
  }

  // Reuse existing row/form styles; no independent visual design or theme.
  function renderAutoArchiveGraceRow(sec) {
    if (!api || typeof api.autoArchiveGraceRead !== "function" || typeof api.autoArchiveGraceSet !== "function") return;
    var row = sec.row({
      title: "Auto-archive delay after a PR merges or closes",
      sentence: "How long a Code session stays in the list after its pull request is merged or closed.",
      details: ["It works only while Anthropic's own setting to archive sessions after a pull request is on. During the delay the session shows the time left and a Keep this session button. Custom takes 1 to 10,080 whole minutes."],
      keywords: "grace native sweep 5 minutes safety checks inactivity rule recalculates disabling cancels persists restarts countdown"
    });
    var select = row.control(selectBox("Delay after merged or closed PR confirmation", [
      ["0", "Immediately"], ["5", "5 minutes"], ["15", "15 minutes"], ["30", "30 minutes"],
      ["60", "1 hour"], ["custom", "Custom..."]
    ].map(function (p) { return { value: p[0], text: p[1] }; }), "0", controls));
    select.id = "cdbx-archive-grace-preset";
    var save = row.control(button("Save", "cdbx-btn", submit));
    save.setAttribute("aria-label", "Save archive delay");
    var box = row.below(el("div", "cdbx-editor"));
    var customLabel = box.appendChild(el("label", null, "Custom delay (1-10080 whole minutes)"));
    customLabel.htmlFor = "cdbx-archive-grace-custom";
    var custom = box.appendChild(el("input", "cdbx-input")); custom.id = customLabel.htmlFor;
    custom.type = "number"; custom.min = "1"; custom.max = "10080"; custom.step = "1";
    var said = row.below(el("p", "cdbx-said"));
    said.setAttribute("role", "status");
    var busy = false, locked = true;
    function controls() {
      var isCustom = select.value === "custom";
      box.hidden = custom.hidden = customLabel.hidden = !isCustom;
      select.disabled = save.disabled = busy || locked; custom.disabled = busy || locked || !isCustom;
    }
    function show(res) {
      if (failed(res)) { row.setState("Unavailable: " + reason(res)); controls(); return; }
      locked = !!res.lockedByJsonc;
      select.value = [0, 5, 15, 30, 60].indexOf(res.minutes) >= 0 ? String(res.minutes) : "custom";
      custom.value = String(res.minutes || 1); controls();
      row.setState(res.warning || "");
      row.lock(locked);
    }
    function submit() {
      if (busy || locked) return;
      var minutes = select.value === "custom" ? Number(custom.value) : Number(select.value);
      if (!Number.isInteger(minutes) || minutes < (select.value === "custom" ? 1 : 0) || minutes > 10080) {
        said.textContent = "Enter a whole number from 1 to 10080 minutes."; custom.focus(); return;
      }
      busy = true; controls(); said.textContent = "Saving...";
      api.autoArchiveGraceSet(minutes).then(function (res) {
        busy = false;
        if (failed(res)) { controls(); said.textContent = "Could not save delay: " + reason(res); return; }
        said.textContent = ""; show(res); toast("Archive delay saved");
      }, function (error) { busy = false; controls(); said.textContent = "Could not save delay: " + String(error); });
    }
    controls();
    api.autoArchiveGraceRead().then(show, function (error) { row.setState("Unavailable: " + String(error)); });
    return row;
  }

  // --- Code: Auto-fix notices (ready to merge, comments after merge) -------
  // Off by default. Main side: cdb-autofix-merge-ready:* in
  // js/extra_settings_main.js; the wrappers in
  // patches/community/add_feature_autofix_merge_ready.nim and
  // add_feature_autofix_post_merge.nim read it on every sweep, so it applies live.
  function renderAutoFixMergeReadyRow(sec) {
    return sec.toggle({
      title: "Auto-fix notices: ready to merge, comments after merge",
      sentence: "Tells the Code session when its pull request can be merged or gets comments afterwards; each notice uses one model turn.",
      details: ["Only pull requests with Auto-fix on are watched. Claude reports and then waits for you; it never merges. Besides the model turn, each watched pull request costs one GitHub read."],
      keywords: "checks green reviews done conflicts owners members collaborators bots quoted informational 7 days auto-merge replies sweep",
      ariaLabel: "Auto-fix notices: ready to merge, comments after merge",
      read: "autoFixMergeReadyRead",
      write: "autoFixMergeReadySet",
      // Opt-in: only an explicit true is on.
      isOn: function (res) { return res.enabled === true; },
      writeArg: function (next) { return next; },
      toast: function (next) {
        return next
          ? "Auto-fix sessions are told when their PR is ready to merge and about comments after merge"
          : "Auto-fix no longer sends ready-to-merge or post-merge notices";
      },
      errorPrefix: "Could not change the setting: "
    });
  }

  // --- Computer Use: Escape stops it (issue #323) -------------------------
  // Off by default. Main side: cdb-cu-esc:* in js/extra_settings_main.js;
  // patches/community/add_feature_cu_escape_abort.nim reads the switch each
  // time Computer Use takes its lock (every session type: the Code tab and local
  // Cowork take it at the first Computer Use action of a turn), so a flip
  // applies from the next task.
  // One setting, one spec, two pages: Community (its "Computer Use" section) and
  // Computer Use (Options). Each page reads the switch afresh when it is drawn.
  function renderCuEscapeAbortRow(sec) { return sec.toggle(cuEscapeAbortSpec()); }
  function cuEscapeAbortSpec() {
    return {
      title: "Escape stops Computer Use",
      sentence: "Press Escape anywhere to stop Claude while it uses the computer.",
      details: ["It applies from the next Computer Use task. What Escape does depends on the desktop:", { dl: [
        ["X11, Hyprland 0.55 or newer", "Escape stops Claude and still reaches your apps."],
        ["KDE Plasma (Wayland)", "While Claude is working, Escape only stops Computer Use. It does not close Overview, menus or the launcher, does not cancel a window move and does not reach the app. Alt+Tab and the lock screen work as usual. If another global shortcut already uses Escape, the stop key is not enabled."],
        ["sway", "Escape still reaches your apps, unless your sway configuration has \"seat * keyboard_grouping none\"; then it is taken while Claude is working. An Escape binding in sway's default mode keeps the stop key off."],
        ["GNOME and other desktops", "Not available. Use Stop sharing or Stop, or set your own key under Custom Shortcuts."],
        ["Switched off", "Anthropic's behavior: on X11 Escape stops Computer Use and is taken while Claude is working; elsewhere Escape works only in Claude's own window."]
      ] }],
      keywords: "abort cancel keyboard shortcut kglobalaccel xinput hyprland sway kde x11 wayland",
      ariaLabel: "Escape stops Computer Use",
      read: "cuEscRead",
      write: "cuEscSet",
      // The downstream Windows build carries this page; its main side answers
      // "Linux only" and the row must not appear there.
      hideIf: function (res) { return failed(res) && /Linux only/.test(reason(res)); },
      // Opt-in: only an explicit true is on.
      isOn: function (res) { return res.enabled === true; },
      writeArg: function (next) { return next; },
      toast: function (next) {
        return next
          ? "Escape stops Computer Use from the next task"
          : "Escape handling is back to Anthropic's behavior";
      },
      errorPrefix: "Could not change the setting: "
    };
  }

  // --- Code: Jira issue tracker ---------------------------------------------
  // Off by default. Every channel (cdb-jira-pref:*) belongs to
  // patches/community/add_feature_jira_tracker.nim; the token is write-only.
  function renderJiraTrackerRow(sec) {
    if (!api || typeof api.jiraPrefRead !== "function" || typeof api.jiraPrefSet !== "function" ||
        typeof api.jiraPrefTest !== "function") return;
    var busy = false, last = null;
    var row = sec.toggle({
      title: "Jira issue tracker",
      sentence: "Shows your Jira tickets in the sidebar and lets you hand one to a Code session.",
      details: [
        "Ctrl+Shift+J opens it too. You see your Jira Cloud tickets as a list, can change their status, and Send to agent starts a Code session in a folder you pick, with the ticket in its first message.",
        "It needs your Jira Cloud site, your Atlassian email and an API token. The token is encrypted by the system keyring and belongs to this profile only.",
        "Off means no Jira row and no requests to Jira."
      ],
      keywords: "jira atlassian ticket issue jql transition status board agent api token keyring sidebar ctrl+shift+j",
      ariaLabel: "show the Jira issue tracker",
      read: "jiraPrefRead",
      write: "jiraPrefSet",
      isOn: function (res) { return res.enabled === true; },
      // The form's read is newer than the switch's after a save.
      state: function (on, res) {
        var r = last || res;
        return r.site && r.tokenSet ? "" : "not set up";
      },
      writeArg: function (next) { return { enabled: next }; },
      toast: function (next) { return next ? "Jira tracker on" : "Jira tracker off"; },
      errorPrefix: "Could not change the Jira setting: ",
      // Nothing is read again: that would replace what is being typed in the form.
      settled: function () {
        if (!last) return;
        last.enabled = row.isOn();
        controls();
        if (last.enabled && (!last.site || !last.tokenSet)) setOpen(true);
      }
    });
    if (!row) return row;
    function input(type, max) {
      var i = el("input", "cdbx-input");
      i.type = type; i.maxLength = max; i.spellcheck = false;
      i.autocomplete = type === "password" ? "new-password" : "off";
      return i;
    }
    function field(id, label, control, wide) {
      var box = el("div", "cdbx-jira-field" + (wide ? " cdbx-jira-wide" : ""));
      var l = el("label", null, label);
      l.htmlFor = id; control.id = id;
      box.appendChild(l); box.appendChild(control);
      return box;
    }
    function btn(text) { return button(text, "cdbx-btn"); }
    var site = input("url", 300), email = input("email", 254), token = input("password", 600);
    site.placeholder = "https://your-team.atlassian.net";
    var template = el("textarea", "cdbx-area");
    template.rows = 12; template.maxLength = 10000; template.spellcheck = false;
    var save = btn("Save site, email and token"), forget = btn("Forget token"), test = btn("Test connection");
    var saveTpl = btn("Save template"), resetTpl = btn("Reset template");
    var state = el("div", "cdbx-jira-status", "Loading...");
    state.setAttribute("role", "status"); state.setAttribute("aria-live", "polite");
    var form = el("div", "cdbx-jira-form"), actions = el("div", "cdbx-jira-actions"), tplActions = el("div", "cdbx-jira-actions");
    [save, forget, test].forEach(function (n) { actions.appendChild(n); });
    [saveTpl, resetTpl].forEach(function (n) { tplActions.appendChild(n); });
    [field("cdbx-jira-site", "Jira Cloud site", site), field("cdbx-jira-email", "Atlassian account email", email),
      field("cdbx-jira-token", "API token (write-only)", token), actions, state,
      field("cdbx-jira-template", "Send to agent prompt ({{key}} {{summary}} {{url}} {{type}} {{priority}} {{description}})", template, true),
      tplActions].forEach(function (n) { form.appendChild(n); });
    var tokenBox = token.parentNode, tokenLabel = tokenBox.querySelector("label");
    var labelRow = el("div", "cdbx-jira-labelrow"), tip = el("span", "cdbx-jira-info");
    var info = el("button", "cdbx-jira-i", "i"), pop = el("div", "cdbx-jira-pop");
    info.type = "button";
    info.setAttribute("aria-label", "Which scopes the token needs");
    info.setAttribute("aria-expanded", "false");
    pop.id = "cdbx-jira-scopes";
    pop.hidden = true;
    info.setAttribute("aria-controls", pop.id);
    tip.appendChild(info); tip.appendChild(pop);
    tokenBox.insertBefore(labelRow, tokenLabel);
    labelRow.appendChild(tokenLabel); labelRow.appendChild(tip);
    var pinned = false, hovered = false, focused = false, checks = null;
    function syncTip() {
      var open = pinned || hovered || focused;
      pop.hidden = !open;
      info.setAttribute("aria-expanded", open ? "true" : "false");
    }
    function onKey(e) {
      if (!tip.isConnected) { document.removeEventListener("keydown", onKey, true); return; }
      if (e.key !== "Escape" || pop.hidden) return;
      // Escape closes the popover only; the Settings dialog stays open.
      e.stopPropagation();
      pinned = hovered = focused = false; syncTip();
    }
    function onDown(e) {
      if (!tip.isConnected) { document.removeEventListener("mousedown", onDown, true); return; }
      if (pinned && !tip.contains(e.target)) { pinned = hovered = false; syncTip(); }
    }
    tip.addEventListener("mouseenter", function () { hovered = true; syncTip(); });
    tip.addEventListener("mouseleave", function () { hovered = false; syncTip(); });
    info.addEventListener("focus", function () { focused = true; syncTip(); });
    info.addEventListener("blur", function () { focused = false; syncTip(); });
    info.addEventListener("click", function () { pinned = !pinned; syncTip(); });
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("mousedown", onDown, true);
    function fillScopes(groups) {
      while (pop.firstChild) pop.removeChild(pop.firstChild);
      pop.appendChild(el("p", "cdbx-jira-pop-lead", "A classic token needs no scopes. A scoped token needs these:"));
      (Array.isArray(groups) ? groups : []).forEach(function (g) {
        var box = el("div", "cdbx-jira-scope-group"), list = el("div", "cdbx-jira-scope-list");
        box.appendChild(el("div", "cdbx-jira-scope-name", g && g.name));
        (g && Array.isArray(g.scopes) ? g.scopes : []).forEach(function (sc) { list.appendChild(el("code", null, sc)); });
        box.appendChild(list);
        pop.appendChild(box);
      });
    }
    function showChecks(list) {
      if (checks) { checks.remove(); checks = null; }
      if (!Array.isArray(list) || !list.length) return;
      checks = el("ul", "cdbx-jira-checks");
      list.forEach(function (c) {
        var li = el("li", null, (c && c.feature) + ": " + (c && c.text));
        li.setAttribute("data-state", c && c.state);
        checks.appendChild(li);
      });
      state.parentNode.insertBefore(checks, state.nextSibling);
    }
    // The form stays folded behind its own button, before the switch.
    var config = row.row.below(el("div", "cdbx-editor"));
    config.id = "cdbx-jira-config";
    config.hidden = true;
    config.appendChild(form);
    var open = button("Set up", "cdbx-btn", function () { setOpen(config.hidden); });
    open.setAttribute("aria-controls", config.id);
    row.row.aside.insertBefore(open, row.row.aside.firstChild);
    function setOpen(on) {
      config.hidden = !on;
      var word = on ? "Hide" : last && last.site && last.tokenSet ? "Configure" : "Set up";
      open.textContent = word;
      open.setAttribute("aria-label", word + ": Jira issue tracker");
      open.setAttribute("aria-expanded", String(on));
    }
    setOpen(false);
    function controls() {
      var keyring = !!(last && last.keyringOk), saved = !!(last && last.tokenSet), on = !!(last && last.enabled);
      site.disabled = busy; email.disabled = busy; token.disabled = busy || !keyring; save.disabled = busy;
      forget.disabled = busy || !saved; test.disabled = busy || !saved || !on;
      template.disabled = busy; saveTpl.disabled = busy; resetTpl.disabled = busy;
    }
    function show(res) {
      if (failed(res)) { state.textContent = "Unavailable: " + reason(res); return; }
      last = res;
      site.value = res.site || ""; email.value = res.email || ""; token.value = "";
      template.value = res.template || res.defaultTemplate || "";
      fillScopes(res.scopes);
      state.textContent = !res.keyringOk
        ? "The system keyring is not available (" + (res.keyringBackend || "unknown") + "), so a token cannot be stored. Start GNOME Keyring or KWallet and restart Claude."
        : res.tokenSet ? "Token saved, encrypted by the system keyring." : "No token saved.";
      controls();
      setOpen(!config.hidden);
      row.redraw();
    }
    function run(promise, done) {
      busy = true; controls();
      promise.then(function (res) { busy = false; done(res); controls(); },
        function (e) { busy = false; controls(); state.textContent = String(e && e.message ? e.message : e); });
    }
    save.addEventListener("click", function () {
      var fields = { site: site.value.trim(), email: email.value.trim() };
      if (token.value) fields.token = token.value;
      var hadToken = !!(last && last.tokenSet), oldSite = last ? last.site || "" : "";
      run(api.jiraPrefSet(fields), function (res) {
        if (failed(res)) { state.textContent = "Could not save: " + reason(res); return; }
        show(res);
        if (hadToken && !fields.token && !res.tokenSet && (res.site || "") !== oldSite) {
          state.textContent = "The site changed, so the saved token was cleared. Enter the API token for " + (res.site || "the new site") + " and save again.";
          toast("Jira site saved; the token was cleared");
          return;
        }
        toast("Jira site, email and token saved");
      });
    });
    forget.addEventListener("click", function () {
      run(api.jiraPrefSet({ token: null }), function (res) {
        if (failed(res)) { state.textContent = "Could not forget the token: " + reason(res); return; }
        show(res); toast("Jira token forgotten");
      });
    });
    test.addEventListener("click", function () {
      state.textContent = "Testing...";
      showChecks(null);
      run(api.jiraPrefTest(), function (res) {
        if (failed(res)) { state.textContent = "Test failed: " + reason(res); return; }
        state.textContent = "Connected as " + (res.displayName || "your Atlassian account") + (res.token ? " \u00b7 " + res.token + " token" : "");
        showChecks(res.checks);
      });
    });
    saveTpl.addEventListener("click", function () {
      run(api.jiraPrefSet({ template: template.value }), function (res) {
        if (failed(res)) { toast("Could not save the template: " + reason(res), true); return; }
        show(res); toast("Prompt template saved");
      });
    });
    resetTpl.addEventListener("click", function () {
      run(api.jiraPrefSet({ template: null }), function (res) {
        if (failed(res)) { toast("Could not reset the template: " + reason(res), true); return; }
        show(res); toast("Prompt template reset");
      });
    });
    controls();
    api.jiraPrefRead().then(show, function (e) { state.textContent = "Unavailable: " + String(e); });
    return row;
  }


  // --- Code: native dialog with "Allow always" for starting other sessions --
  // Off by default. Main side: cdb-session-start:* in js/extra_settings_main.js;
  // the broker hook in patches/community/add_feature_session_start_always_allow.nim
  // reads the switch and the remembered approvals on every ask, so it applies
  // live. Approvals are only ever added by the native dialog; this row can show
  // how many are remembered and forget them, never add one.
  function renderSessionStartAlwaysAllowRow(sec) {
    var count = el("p", null, "");
    count.setAttribute("role", "status");
    var forget = button("Forget remembered approvals", "cdbx-btn");
    forget.disabled = true;
    var canForget = !!api && typeof api.sessionStartAlwaysAllowForget === "function";
    var row = sec.toggle({
      title: "Native dialog with 'Allow always' for starting other sessions",
      sentence: "Asks in a system dialog, with an Allow always choice, when Claude wants to start another Code session.",
      caution: "Switching this off forgets every remembered approval.",
      details: [
        "The dialog offers Deny, Allow once and Allow always. Allow always is remembered for that project and its default destination only; another folder asks again.",
        "Off keeps Anthropic's card in the chat. Switching it off also forgets every remembered approval."
      ].concat(canForget ? [count, forget] : []),
      keywords: "native dialog asking project displayed local destination different folder asks separately permission mode nothing inside host environment preset cloud hidden minimized approvals grants deny allow once",
      ariaLabel: "use a native dialog with Allow always for starting other sessions",
      read: "sessionStartAlwaysAllowRead",
      write: "sessionStartAlwaysAllowSet",
      // Opt-in: only an explicit true is on.
      isOn: function (res) { return res.enabled === true; },
      writeArg: function (next) { return next; },
      toast: function (next) {
        return next
          ? "Starting other sessions now asks in a native dialog"
          : "Starting other sessions asks in the chat again; remembered approvals were forgotten";
      },
      errorPrefix: "Could not change the setting: ",
      // Off forgets the approvals: count them again.
      settled: function () { if (canForget) refresh(); }
    });
    if (!row || !canForget) return row;
    function show(res) {
      if (failed(res)) { count.textContent = ""; forget.disabled = true; return; }
      var n = typeof res.grants === "number" ? res.grants : 0;
      count.textContent = n === 0 ? "No remembered approvals."
        : n === 1 ? "1 project/destination approval remembered." : n + " project/destination approvals remembered.";
      forget.disabled = n === 0;
    }
    function refresh() { api.sessionStartAlwaysAllowRead().then(show, function () { show({ ok: false }); }); }
    refresh();
    forget.addEventListener("click", function () {
      forget.disabled = true;
      api.sessionStartAlwaysAllowForget().then(function (res) {
        if (failed(res)) { toast("Could not forget the approvals: " + reason(res), true); refresh(); return; }
        show(res);
        toast("Remembered session-start approvals forgotten");
      }, function (err) {
        toast("Could not forget the approvals: " + errText(err), true);
        refresh();
      });
    });
    return row;
  }

  // --- Computer Use: ask before controlling an app --------------------------
  // On by default (main answers enabled unless the key is false). Main side:
  // cdb-cu-ask:* in js/extra_settings_main.js; the tool side js/cu_consent.js.
  function renderCuAskRow(sec, panel, ctx) {
    var CAUTION = "Off: screenshots show the whole screen.";
    var row = sec.toggle({
      title: "Ask before Computer Use controls an app",
      sentence: "Claude asks you before it uses an app; when off, it can use every app without asking.",
      caution: CAUTION,
      details: [
        "Claude names the apps it wants in a card in the chat. Approved apps get full control, clicks and typing; " +
          "clicks and typing in other apps are refused.",
        "Where the desktop can filter screenshots, they show only the approved apps; see This desktop above.",
        "Off: every app can be controlled without asking, and screenshots show the whole screen.",
        "KDE Plasma (Wayland) always asks, whatever this switch says."
      ],
      keywords: "approve consent permission card",
      ariaLabel: "ask before Computer Use controls an app",
      read: "cuAskRead",
      write: "cuAskSet",
      // The downstream Windows build carries this page; its main side answers
      // "Linux only" and the row must not appear there.
      hideIf: function (res) { return failed(res) && /Linux only/.test(reason(res)); },
      isOn: function (res) { return res.enabled === true; },
      writeArg: function (next) { return next; },
      toast: function (next) {
        return next
          ? "Computer Use asks before it controls an app"
          : "Computer Use controls apps without asking";
      },
      errorPrefix: "Could not change the setting: "
    });
    if (row && ctx && typeof ctx.watch === "function") {
      ctx.watch(function (st) {
        row.row.setCaution(st.screenshots && st.screenshots.kwin === true
          ? "KDE Plasma (Wayland) always asks, whatever this switch says." : CAUTION);
      });
    }
    return row;
  }

  // --- Computer Use: read app controls through accessibility (#306) --------
  function renderCuAxRow(sec) {
    return sec.toggle({
      title: "Computer Use: read app controls (accessibility)",
      badge: "Experimental",
      sentence: "Lets Claude find buttons and fields by name instead of only from screenshots.",
      details: [
        "It works best with GTK, Qt, Firefox and LibreOffice apps; Electron and Chromium apps usually show nothing. " +
          "It switches the desktop's accessibility service on while Claude works and restores it afterwards. " +
          "It applies to new Computer Use sessions."
      ],
      keywords: "at-spi atspi a11y accessibility gtk qt firefox libreoffice tree",
      ariaLabel: "let Computer Use read app controls through the accessibility service",
      read: "cuAxRead",
      write: "cuAxSet",
      // The downstream Windows build carries this page; its main side answers
      // "Linux only" and the row must not appear there.
      hideIf: function (res) { return failed(res) && /Linux only/.test(reason(res)); },
      isOn: function (res) { return res.enabled === true; },
      writeArg: function (next) { return next; },
      toast: function (next) {
        return next
          ? "Computer Use will read app controls in new sessions"
          : "Computer Use goes back to screenshots only";
      },
      errorPrefix: "Could not change the setting: "
    });
  }

  // --- shortcuts: the Ctrl+Shift+T theme gallery ---------------------------
  // The one row here that is ON unless you say otherwise: the shortcut is how a
  // fresh install finds the themes at all, so an absent key means on and only an
  // explicit false takes it away.
  function renderThemePickerRow(sec) {
    return sec.toggle({
      title: "Theme picker",
      sentence: "Press Ctrl+Shift+T to choose a theme from a gallery you can search.",
      caution: "Takes Ctrl+Shift+T from Anthropic's Reopen Closed Session.",
      details: ["While this is on, the key opens the gallery instead of Anthropic's Reopen Closed Session. That command stays in the File menu on the Code tab. It is on by default."],
      keywords: "shortcut hotkey gallery card palette",
      ariaLabel: "open the theme gallery with Ctrl+Shift+T",
      read: "pickerRead",
      write: "pickerSet",
      isOn: function (res) { return res.enabled !== false; },
      writeArg: function (next) { return next; },
      toast: function (next) {
        return next
          ? "Theme picker on - Ctrl+Shift+T opens the gallery"
          : "Theme picker off - Ctrl+Shift+T is left to Claude";
      },
      errorPrefix: "Could not change the theme picker: "
    });
  }

  function renderCustomShortcutsRow(sec) {
    return sec.toggle(customShortcutsSpec({
      sentence: "Lets you use your own keys for voice, Read aloud, chats, Send now and stopping Claude.",
      details: [
        "The actions are Voice mode, New voice chat, Read aloud, Send now on queued messages, Cancel Quick write, Stop Computer Use, Previous and Next own message, Export chat, and Read replies aloud on/off. No key is set until you choose one.",
        "Choose the keys in Settings > Extra > Custom Shortcuts."
      ],
      links: [{ text: "Settings > Extra > Custom Shortcuts", kind: "shortcuts" }],
      keywords: "hotkey keybind voice mode speech tts read aloud dictate send now queue queued cancel quick write stop computer use escape shortcut jump previous next own message export chat read replies"
    }));
  }

  function renderTransparentChatComposerRow(sec) {
    return sec.toggle({
      title: "Frosted message input",
      sentence: "Gives the message box a rounded, frosted look instead of the solid strip.",
      details: ["Works with themes on or off. Approval cards keep their backgrounds. Text that scrolls by may show behind the controls around the box."],
      keywords: "composer chat bar blur glass translucent footer strip",
      ariaLabel: "Frosted message input",
      read: "transparentChatComposerRead", write: "transparentChatComposerSet",
      hideIf: function (res) { return failed(res) && /Linux only/.test(reason(res)); },
      isOn: function (r) { return r.enabled === true; },
      writeArg: function (on) { return on; },
      errorPrefix: "Could not change message input appearance: ",
      toast: function (on) { return on ? "Frosted message input enabled" : "Original message input appearance restored"; }
    });
  }

  function renderFrostedReplyFieldRow(sec) {
    return sec.toggle({
      title: "Frost only the input field",
      sentence: "Keeps the frosted look inside the input field instead of the larger panel around it.",
      tags: ["Needs Frosted message input"],
      details: ["It has an effect only while Frosted message input is on. Off uses the rounded outer panel."],
      keywords: "composer chat bar blur glass translucent footer strip",
      ariaLabel: "Frost only the input field",
      read: "frostedReplyFieldRead", write: "frostedReplyFieldSet",
      hideIf: function (res) { return failed(res) && /Linux only/.test(reason(res)); },
      isOn: function (r) { return r.enabled === true; },
      writeArg: function (on) { return on; },
      errorPrefix: "Could not change frost placement: ",
      toast: function (on) { return on ? "Input-field frost enabled" : "Outer-panel frost restored"; }
    });
  }

  function renderSidebarSessionsRow(sec) {
    return sec.toggle({
      title: "Sessions in the sidebar",
      sentence: "Adds a Sessions row to the sidebar that opens the full list, archived sessions included.",
      details: ["The row is under Search in the sidebars of the Chat and Code tabs. You can move or hide it in Edit sidebar and More. The list has an Active and an Archived tab."],
      keywords: "sessions archived archive list view all history sidebar nav chat recents",
      ariaLabel: "Sessions in the sidebar",
      read: "sidebarSessionsRead", write: "sidebarSessionsSet",
      hideIf: function (res) { return failed(res) && /Linux only/.test(reason(res)); },
      isOn: function (r) { return r.enabled === true; },
      writeArg: function (on) { return on; },
      errorPrefix: "Could not change the Sessions row: ",
      toast: function (on) { return on ? "Sessions row added to the sidebar" : "Sessions row removed"; }
    });
  }

  // Model favorites bar, with its position and the list of favorites below the
  // switch. Main side: cdb-model-favorites:* in js/extra_settings_main.js. The
  // model list is what js/model_favorites_page.js last saw in upstream's model
  // selector (localStorage), so it needs no list of its own.
  function renderModelFavoritesRow(sec) {
    var row = sec.toggle({
      title: "Model favorites",
      sentence: "Switches the Code tab's model with one click, from buttons next to the message input.",
      details: [
        "The buttons sit above the message input, next to the model button or in a movable panel. Besides models, the list can hold effort levels, an Ultracode switch, dividers and line breaks.",
        "A click does what a pick in Claude's own model menu does, so the model also becomes the default for new sessions.",
        "Off leaves only Claude's own model menu."
      ],
      keywords: "model favorites favourites quick switch picker opus sonnet haiku fable effort floating",
      ariaLabel: "Model favorites",
      read: "modelFavoritesRead", write: "modelFavoritesSet",
      isOn: function (r) { return r.enabled === true; },
      writeArg: function (on) { return on; },
      errorPrefix: "Could not change model favorites: ",
      toast: function (on) { return on ? "Model favorites added to the Code tab" : "Model favorites removed"; },
      hideIf: function (res) { return failed(res) && /Linux only/.test(reason(res)); },
      settled: function () { refresh(); }
    });
    if (!row || typeof api.modelFavoritesViewSet !== "function") return row;
    // Like the Jira row: the settings stay folded behind a button before the switch.
    var config = row.row.below(el("div", "cdbx-editor"));
    config.id = "cdbx-model-favorites-config";
    config.hidden = true;
    var open = button("Configure", "cdbx-btn", function () { setOpen(config.hidden); });
    open.setAttribute("aria-controls", config.id);
    row.row.aside.insertBefore(open, row.row.aside.firstChild);
    function setOpen(on) {
      config.hidden = !on;
      var word = on ? "Hide" : "Configure";
      open.textContent = word;
      open.setAttribute("aria-label", word + ": Model favorites");
      open.setAttribute("aria-expanded", String(on));
      if (on) refresh();
    }
    var box = config.appendChild(el("div", "cdbx-mf-options"));
    setOpen(false);
    // The bar stores the model list a moment after it is first drawn, which can be
    // while this panel is open: look again for a few seconds as long as it is empty.
    var timer = 0;
    function refresh(tries) {
      window.clearTimeout(timer);
      if (!config || config.hidden) return;
      var left = tries === undefined ? 12 : tries;
      if (tries === undefined || modelFavoritesCatalog().length) {
        api.modelFavoritesRead().then(function (res) {
          if (!failed(res)) drawModelFavorites(box, res);
        }, function () {});
      }
      if (left > 0 && !modelFavoritesCatalog().length) {
        timer = window.setTimeout(function () { if (box.isConnected) refresh(left - 1); }, 500);
      }
    }
    return row;
  }

  function modelFavoritesCatalog() {
    try {
      var list = JSON.parse(window.localStorage.getItem("cdbModelFavoritesCatalog") || "[]");
      // The rows upstream's own menu lists, as the page script stores them.
      return !Array.isArray(list) ? [] : list.filter(function (m) {
        return m && m.id && m.id !== "default" && m.id !== "__default" &&
          (!m.section || m.section === "main" || m.section === "overflow");
      });
    } catch (e) { return []; }
  }

  // A model's name splits into its family and the version chosen beside it. Only a
  // plain "Opus 5.6" or "Claude Opus 5.6" does: a custom model that has a family's
  // name in its own is offered as it is. `long` rows end in a translated "1M".
  // familyOf() in the page script agrees.
  var MODEL_FAMILIES = ["Opus", "Sonnet", "Fable", "Haiku"];
  function modelFavoritesFamily(m) {
    var name = m.long ? m.name.replace(/\s1\s?[^\s\d.]+$/, "") : m.name;
    return MODEL_FAMILIES.filter(function (f) {
      return new RegExp("^(?:Claude )?" + f + " \\d+(?:\\.\\d+)*$", "i").test(name);
    })[0] || "";
  }
  function modelFavoritesVersion(m) {
    return m.name.replace(new RegExp("\\b(?:Claude|" + modelFavoritesFamily(m) + ")\\b", "gi"), "").trim() || m.name;
  }

  // { "latest:opus": the newest Opus, named "Opus latest (Opus 5.6)", ... }
  function modelFavoritesLatest(catalog) {
    var out = {};
    MODEL_FAMILIES.forEach(function (family) {
      var best = null, version = null;
      catalog.forEach(function (m) {
        if (m.disabled || modelFavoritesFamily(m) !== family) return;
        var v = (/\d+(?:\.\d+)*/.exec(m.name) || ["0"])[0].split(".").map(Number);
        var d = 0;
        for (var i = 0; best && !d && i < Math.max(v.length, version.length); i++) d = (v[i] || 0) - (version[i] || 0);
        if (!best || d > 0 || (!d && best.long && !m.long)) { best = m; version = v; }
      });
      if (best) out["latest:" + family.toLowerCase()] = {
        name: family + " latest (" + best.name + ")", version: "Latest",
        family: family, efforts: best.efforts
      };
    });
    return out;
  }

  // A family's versions as [id, label], oldest first, "latest" last.
  function modelFavoritesVersions(catalog, latest, family) {
    function version(m) { return (/\d+(?:\.\d+)*/.exec(m.name) || ["0"])[0].split(".").map(Number); }
    function byVersion(a, b) {
      var x = version(a), y = version(b);
      for (var i = 0; i < Math.max(x.length, y.length); i++) {
        var d = (x[i] || 0) - (y[i] || 0);
        if (d) return d;
      }
      return 0;
    }
    var list = catalog.filter(function (m) { return modelFavoritesFamily(m) === family; })
      .sort(byVersion).map(function (m) {
        return [m.id, modelFavoritesVersion(m) + (m.disabled ? " (unavailable)" : "")];
      });
    var newest = latest["latest:" + family.toLowerCase()];
    if (newest) list.push(["latest:" + family.toLowerCase(), newest.version]);
    return list;
  }

  // What "Add model" offers: a family starts at its latest version, a model
  // outside the families is offered as it is.
  function modelFavoritesChoices(catalog, latest) {
    var out = [];
    MODEL_FAMILIES.forEach(function (family) {
      var versions = modelFavoritesVersions(catalog, latest, family);
      if (versions.length) out.push([versions[versions.length - 1][0], family]);
    });
    catalog.forEach(function (m) { if (!modelFavoritesFamily(m)) out.push([m.id, m.name]); });
    return out;
  }

  function drawModelFavorites(box, res) {
    var catalog = modelFavoritesCatalog();
    var latest = modelFavoritesLatest(catalog);
    var locked = res.viewLockedByJsonc === true;
    var view = { position: res.position, mode: res.mode, clawdSpace: res.clawdSpace === true, items: [] };
    (res.items || []).forEach(function (it) {
      if (it && it.id && it.selected !== false) view.items.push({ id: it.id, effort: it.effort || "" });
    });
    function save() {
      api.modelFavoritesViewSet(view).then(function (r) {
        if (failed(r)) toast("Could not save model favorites: " + reason(r), true);
      }, function (err) {
        toast("Could not save model favorites: " + (err && err.message ? err.message : String(err)), true);
      });
    }
    function select(label, value, choices, onPick) {
      var s = el("select", "cdbx-select");
      s.setAttribute("aria-label", label);
      s.disabled = locked;
      choices.forEach(function (c) {
        var o = el("option", null, c[1]);
        o.value = c[0];
        s.appendChild(o);
      });
      s.value = value;
      s.addEventListener("change", function () { onPick(s.value); save(); });
      return s;
    }
    function line(label, control) {
      var d = el("div", "cdbx-mf-line");
      d.appendChild(el("span", "cdbx-mf-label", label));
      d.appendChild(control);
      return d;
    }
    // What can be listed besides models: every effort level and Ultracode.
    function extras() {
      var out = {};
      catalog.forEach(function (m) {
        (m.efforts || []).forEach(function (e) {
          if (!out["effort:" + e.id]) out["effort:" + e.id] = { name: "Effort: " + e.name, efforts: [] };
        });
      });
      out.ultracode = { name: "Ultracode (on/off)", efforts: [] };
      out.divider = { name: "Divider", efforts: [] };
      out.break = { name: "Line break", efforts: [] };
      return out;
    }
    function isLayout(id) { return id === "divider" || id === "break"; }
    function isExtra(id) { return id === "ultracode" || isLayout(id) || id.indexOf("effort:") === 0; }
    function modelOf(id) {
      return extras()[id] || latest[id] || catalog.filter(function (m) { return m.id === id; })[0] || null;
    }
    function button(text, label, off, onClick) {
      var b = el("button", "cdbx-btn", text);
      b.type = "button";
      b.setAttribute("aria-label", label);
      b.disabled = locked || off;
      b.addEventListener("click", function () { onClick(); save(); draw(); });
      return b;
    }
    // Mouse drag instead of HTML5 drag and drop, which is unreliable on Wayland;
    // the arrow keys move the focused entry.
    function move(it, to) {
      var from = view.items.indexOf(it);
      if (to < 0 || to >= view.items.length || to === from) return false;
      view.items.splice(from, 1);
      view.items.splice(to, 0, it);
      return true;
    }
    // The row lifts off and follows the pointer, the others slide aside, and a
    // marker shows the place it drops into. Positions are read from offsetTop,
    // which the sliding transforms do not move.
    function drag(row, it, start) {
      var list = row.parentNode;
      var grab = start.clientY - row.getBoundingClientRect().top;
      var marker = el("div", "cdbx-mf-marker");
      list.appendChild(marker);
      row.classList.add("cdbx-mf-dragging");
      function lines() { return Array.prototype.slice.call(list.querySelectorAll(".cdbx-mf-item")); }
      function topOf(n) { return list.getBoundingClientRect().top + n.offsetTop; }
      function follow(y) {
        marker.style.top = row.offsetTop + "px";
        marker.style.height = row.offsetHeight + "px";
        row.style.transform = "translateY(" + (y - grab - topOf(row)) + "px)";
      }
      function shift(before) {
        var was = lines().map(function (n) { return [n, n.offsetTop]; });
        list.insertBefore(row, before);
        was.forEach(function (pair) {
          var n = pair[0], by = pair[1] - n.offsetTop;
          if (n === row || !by) return;
          n.style.transition = "none";
          n.style.transform = "translateY(" + by + "px)";
          void n.offsetHeight; // apply the old place before sliding to the new one
          n.style.transition = "";
          n.style.transform = "";
        });
      }
      function onMove(e) {
        if (e.buttons === 0) { onUp(); return; } // released outside the window
        var others = lines().filter(function (n) { return n !== row; });
        var before = others.filter(function (n) { return e.clientY < topOf(n) + n.offsetHeight / 2; })[0];
        if (before) {
          if (row.nextSibling !== before) shift(before);
        } else if (others.length) {
          var last = others[others.length - 1];
          if (last.nextSibling !== row) shift(last.nextSibling);
        }
        follow(e.clientY);
      }
      function onUp() {
        document.removeEventListener("mousemove", onMove, true);
        document.removeEventListener("mouseup", onUp, true);
        // Settle into the marked place, then store the new order.
        row.classList.add("cdbx-mf-dropping");
        row.style.transform = "";
        window.setTimeout(function () {
          var to = lines().indexOf(row);
          row.classList.remove("cdbx-mf-dragging", "cdbx-mf-dropping");
          marker.remove();
          if (move(it, to)) { save(); draw(); }
        }, 140);
      }
      follow(start.clientY);
      document.addEventListener("mousemove", onMove, true);
      document.addEventListener("mouseup", onUp, true);
    }
    function grip(it, row, name) {
      var g = el("button", "cdbx-mf-grip");
      g.type = "button";
      // Six dots, drawn: the braille character for them renders as specks.
      var ns = "http://www.w3.org/2000/svg";
      var icon = document.createElementNS(ns, "svg");
      icon.setAttribute("viewBox", "0 0 10 16");
      icon.setAttribute("aria-hidden", "true");
      [[2.5, 3], [7.5, 3], [2.5, 8], [7.5, 8], [2.5, 13], [7.5, 13]].forEach(function (at) {
        var dot = document.createElementNS(ns, "circle");
        dot.setAttribute("cx", at[0]);
        dot.setAttribute("cy", at[1]);
        dot.setAttribute("r", "1.6");
        dot.setAttribute("fill", "currentColor");
        icon.appendChild(dot);
      });
      g.appendChild(icon);
      g.title = "Drag to reorder";
      g.setAttribute("aria-label", "Reorder " + name + " (drag, or arrow keys)");
      g.disabled = locked;
      g.addEventListener("keydown", function (ev) {
        var step = ev.key === "ArrowUp" ? -1 : ev.key === "ArrowDown" ? 1 : 0;
        if (!step) return;
        ev.preventDefault();
        var to = view.items.indexOf(it) + step;
        if (!move(it, to)) return;
        save();
        draw();
        var next = box.querySelectorAll(".cdbx-mf-grip")[to];
        if (next) next.focus();
      });
      g.addEventListener("mousedown", function (ev) {
        if (ev.button !== 0 || locked) return;
        ev.preventDefault();
        drag(row, it, ev);
      });
      return g;
    }
    function favoriteLine(it, at) {
      var model = modelOf(it.id) || { name: it.id, efforts: [] };
      var d = el("div", "cdbx-mf-line cdbx-mf-item");
      d.appendChild(grip(it, d, model.name));
      var family = isExtra(it.id) ? "" : model.family || modelFavoritesFamily(model);
      d.appendChild(el("span", "cdbx-mf-label", family || model.name + (model.disabled ? " (unavailable)" : "")));
      if (model.reason) d.title = model.reason;
      var version = el("span"), effort = el("span");
      if (it.id === "ultracode" || it.id.indexOf("effort:") === 0) {
        d.appendChild(el("span", "cdbx-mf-note", "Shown only while the current model offers it"));
      } else {
        d.appendChild(version);
        d.appendChild(effort);
      }
      if (family) {
        version.appendChild(select("Version of " + family, it.id, modelFavoritesVersions(catalog, latest, family), function (id) {
          it.id = id;
          // Another version may not offer the chosen effort.
          var offered = (modelOf(id) || {}).efforts || [];
          if (!offered.some(function (e) { return e.id === it.effort; })) it.effort = "";
          draw();
        }));
      }
      if (model.efforts && model.efforts.length) {
        effort.appendChild(select("Effort for " + model.name, it.effort,
          [["", "Keep effort"]].concat(model.efforts.map(function (e) { return [e.id, e.name]; })),
          function (v) { it.effort = v; }));
      }
      d.appendChild(button("\u00d7", "Remove " + model.name, false, function () { view.items.splice(at, 1); }));
      return d;
    }
    function draw() {
      box.textContent = "";
      if (locked) box.appendChild(lockLine());
      box.appendChild(line("Position", select("Position of the favorites", view.position, [
        ["above", "Above the message input"],
        ["inline", "Next to the model button"],
        ["float", "Floating, movable"]
      ], function (v) { view.position = v; draw(); })));
      // Only the bar above the input can run into the mascot.
      if (view.position === "above") {
        var clawd = el("button", "cdbx-switch");
        clawd.type = "button";
        clawd.setAttribute("role", "switch");
        clawd.setAttribute("aria-label", "Keep room for Clawd");
        clawd.setAttribute("aria-checked", view.clawdSpace ? "true" : "false");
        clawd.disabled = locked;
        clawd.addEventListener("click", function () {
          view.clawdSpace = !view.clawdSpace;
          clawd.setAttribute("aria-checked", view.clawdSpace ? "true" : "false");
          save();
        });
        box.appendChild(line("Keep room for Clawd", clawd));
      }
      box.appendChild(line("Show", select("Which models to show", view.mode, [
        ["all", "All models"],
        ["selected", "My favorites"]
      ], function (v) { view.mode = v; draw(); })));
      var all = view.mode !== "selected";
      if (!catalog.length) {
        box.appendChild(el("div", null,
          "The model list appears here once the bar has been shown on the Code tab. Switch it on and open the Code tab."));
        return;
      }
      // With all models shown, the list holds the other buttons only.
      var listed = view.items.filter(function (it) { return !all || isExtra(it.id); });
      var entries = el("div", "cdbx-mf-list");
      box.appendChild(el("div", "cdbx-id cdbx-mf-head",
        (all ? "Other entries (" : "Favorites (") + listed.length + ")"));
      listed.forEach(function (it) { entries.appendChild(favoriteLine(it, view.items.indexOf(it))); });
      var adds = el("div", "cdbx-mf-adds");
      function addMenu(title, choices) {
        if (!choices.length) return;
        var add = select(title, "", [["", "+ " + title]].concat(choices), function (id) {
          if (!id || view.items.length >= 100) return;
          view.items.push({ id: id, effort: "" });
          draw();
        });
        adds.appendChild(add);
      }
      var more = extras();
      function unlisted(id) { return !view.items.some(function (it) { return it.id === id; }); }
      function named(id) { return [id, more[id].name]; }
      if (!all) {
        addMenu("Add model", modelFavoritesChoices(catalog, latest));
      }
      addMenu("Add effort", Object.keys(more).filter(function (id) {
        return id.indexOf("effort:") === 0 && unlisted(id);
      }).map(named));
      // Dividers and line breaks can be listed as often as wanted.
      addMenu("Add other", Object.keys(more).filter(function (id) {
        return id.indexOf("effort:") !== 0 && (isLayout(id) || unlisted(id));
      }).map(named));
      box.appendChild(entries);
      box.appendChild(adds);
    }
    draw();
  }

  // System section in the Code side panel, with its temperature unit. Main
  // side: cdb-system-info:* in js/extra_settings_main.js; the page script in
  // js/system_info_page.js reads both on every page load, so they apply live.
  function renderSystemInfoRow(sec) {
    var row = sec.toggle({
      title: "System info in the side panel",
      sentence: "Shows CPU, memory and disk use in the side panel of a Code session on this computer.",
      details: ["The System section is under Changes. Show more adds use per thread, load, CPU temperature, swap and disk size."],
      keywords: "system cpu memory ram disk storage space usage load temperature swap monitor side panel rail",
      ariaLabel: "System info in the side panel",
      read: "systemInfoRead", write: "systemInfoSet",
      hideIf: function (res) { return failed(res) && /Linux only/.test(reason(res)); },
      isOn: function (r) { return r.enabled === true; },
      writeArg: function (on) { return on; },
      errorPrefix: "Could not change System info: ",
      toast: function (on) { return on ? "System section added to the side panel" : "System section removed"; }
    });
    if (!row || typeof api.systemInfoUnitRead !== "function" || typeof api.systemInfoUnitSet !== "function") return row;

    var unit = sec.row({
      title: "Temperature unit",
      sentence: "The unit of the CPU temperature in System info.",
      details: ["The temperature is shown after Show more."],
      keywords: "temperature unit fahrenheit celsius degrees cpu system info"
    });
    var select = unit.control(selectBox("Temperature unit",
      [{ value: "F", text: "Fahrenheit (\u00b0F)" }, { value: "C", text: "Celsius (\u00b0C)" }], "F"));
    select.disabled = true;
    api.systemInfoUnitRead().then(function (res) {
      if (failed(res)) {
        if (/Linux only/.test(reason(res))) unit.show(false);
        else unit.setState("Unavailable: " + reason(res));
        return;
      }
      select.value = res.unit === "C" ? "C" : "F";
      if (res.lockedByJsonc) { unit.lock(true); return; }
      select.disabled = false;
      select.addEventListener("change", function () {
        var next = select.value === "C" ? "C" : "F";
        function fail(msg) {
          select.disabled = false;
          select.value = next === "C" ? "F" : "C";
          toast("Could not change the temperature unit: " + msg, true);
        }
        select.disabled = true;
        api.systemInfoUnitSet(next).then(function (r) {
          if (failed(r)) { fail(reason(r)); return; }
          select.disabled = false;
          toast(next === "C" ? "Temperature in Celsius" : "Temperature in Fahrenheit");
        }, function (err) { fail(errText(err)); });
      });
    }, function (err) { unit.setState("Unavailable: " + errText(err)); });
    return row;
  }

  // --- chat: read aloud, export, instruction presets (issue #351) ------------
  // Off by default and live: the main side saves and has the chat page kit apply the
  // change in the open pages.
  function chatSwitchSpec(spec) {
    return Object.assign({
      chatSwitch: true,
      ariaLabel: spec.title,
      hideIf: function (res) { return failed(res) && /Linux only/.test(reason(res)); },
      isOn: function (r) { return r.enabled === true; },
      writeArg: function (on) { return on; },
      toast: function (on) { return spec.title + (on ? ": on" : ": off"); },
      errorPrefix: "Could not change " + spec.title + ": ",
      links: [{ text: "Settings > Extra > Custom Shortcuts", kind: "shortcuts" }]
    }, spec);
  }
  function renderAutoReadRow(sec) {
    return sec.toggle(chatSwitchSpec({
      title: "Read replies aloud",
      sentence: "Reads each finished reply aloud once, with Anthropic's own Read aloud.",
      caution: "Each reply counts against Anthropic's Read aloud limit.",
      details: [
        "It covers Chat and Code; Cowork replies are not read in this version. In Code only the reply that ends the whole turn is read, not each message between tool runs.",
        "A reply that you stopped, or that was refused, failed or cut off, is not read. Nothing is read during a voice call or a dictation.",
        "When Anthropic's limit is reached, reading pauses until you switch this off and on or reload the page.",
        "It needs a signed-in claude.ai account and does not cover pop-out windows. You can set a key for it in Settings > Extra > Custom Shortcuts."
      ],
      keywords: "auto read aloud speech tts voice speak listen replies automatically",
      read: "autoReadRead", write: "autoReadSet"
    }));
  }
  function renderChatExportRow(sec) {
    return sec.toggle(chatSwitchSpec({
      title: "Export a chat",
      sentence: "Adds Export chat to a chat's title menu, which saves the chat as Markdown, HTML or JSON.",
      details: [
        "It only reads the chat; nothing on your account changes. You choose whether older versions of messages, thinking and tool calls go in. Uploaded files and images appear by name only.",
        "It covers chats, also those in projects, but not Code or Cowork sessions. It needs a signed-in claude.ai account and does not cover pop-out windows.",
        "The export dialog remembers your last choice. Resetting this page does not clear that. You can set a key for it in Settings > Extra > Custom Shortcuts."
      ],
      keywords: "save download conversation transcript markdown md html json file backup print",
      read: "chatExportRead", write: "chatExportSet"
    }));
  }
  function renderPrefsPresetsRow(sec) {
    var last = null;
    var row = sec.toggle(chatSwitchSpec({
      title: "Instruction presets",
      sentence: "Adds a menu beside Anthropic's Instructions for Claude, to switch between texts you saved.",
      details: [
        "Choosing a preset saves its text into Anthropic's own Instructions for Claude on your account, so it changes on all your devices. If your account links Cowork's instructions with these, it can replace both. The menu asks before a text would be lost.",
        "Presets are stored in a plain file on this computer, and the claude.ai page can read them: put no passwords or keys in them. Resetting this page switches the menu off and keeps your presets.",
        "Up to 50 presets, with names up to 80 and texts up to 32,768 characters, 262,144 for all texts together. It needs a signed-in claude.ai account and does not cover pop-out windows."
      ],
      keywords: "custom instructions preferences personal prompt profile style switch saved texts",
      read: "prefsPresetsRead", write: "prefsPresetsSet",
      // The editor's answer is newer than the switch's after a save.
      state: function (on, res) {
        if ((last || res).problem) return "cannot be read";
        var n = ((last || res).presets || []).length;
        return n ? n + (n === 1 ? " preset" : " presets") : "no presets yet";
      },
      blockedBy: function (on, res) { return (last || res).problem || ""; }
    }));
    // Their names are searchable, also before the editor was opened.
    if (row) row.onState = function (on, res) {
      row.row.setValue(((last || res).presets || []).map(function (p) { return p.name; }).join(" "));
    };
    if (row && typeof api.prefsPresetsSave === "function" && typeof api.prefsPresetsDelete === "function") {
      presetEditor(row, function (res) { last = res; row.redraw(); });
    }
    // Changed elsewhere: the file's list counts again, not the editor's last answer.
    if (row) row.reread = function () { last = null; row.refresh(); };
    return row;
  }

  // A chat setting can change while this page is open, for example by its key. The chat
  // helper (js/chat_page_kit_page.js) then sends this event. claude.ai's own code could
  // send it too, so all it does is to read the switches again.
  function followChatRows(page, handles) {
    function again() {
      if (!page.live()) { leavePage(); return; }
      handles.forEach(function (h) { if (h.reread) h.reread(); else h.refresh(); });
    }
    window.addEventListener("cdb-chat-refresh", again);
    leaving = function () { window.removeEventListener("cdb-chat-refresh", again); };
  }

  // The account's "Instructions for Claude", read only: resolves { ok: true, text } or
  // { ok: false, error }. js/prefs_presets_page.js reads the same address.
  function readInstructions() {
    var stop = new AbortController(), timer = setTimeout(function () { stop.abort(); }, 20000);
    return Promise.resolve().then(function () {
      return window.fetch("/api/account_profile", { method: "GET", credentials: "same-origin", cache: "no-store", signal: stop.signal });
    }).then(function (r) {
      if (r.status === 404) return { ok: true, text: "" };
      if (r.status !== 200) return { ok: false, error: "claude.ai answered with HTTP " + r.status + "." };
      return r.json().then(function (p) {
        var text = p && p.conversation_preferences;
        if (text === null) text = "";
        return typeof text === "string" ? { ok: true, text: text } : { ok: false, error: "claude.ai sent them in an unknown form." };
      }, function () { return { ok: false, error: "claude.ai sent them in an unknown form." }; });
    }).then(null, function () { return { ok: false, error: "claude.ai could not be reached." }; })
      .then(function (r) { clearTimeout(timer); return r; });
  }

  // The list of presets behind the row's own button. Every answer of the main side is
  // the whole list, and goes to onList too.
  function presetEditor(row, onList) {
    var res = null, busy = false, form = null;
    var box = row.row.below(el("div", "cdbx-editor cdbx-presets"));
    box.id = "cdbx-presets";
    box.hidden = true;
    var body = box.appendChild(el("div")), said = box.appendChild(el("p", "cdbx-said"));
    said.setAttribute("role", "status");
    function say(text) { said.textContent = text || ""; }
    var open = button("Edit presets", "cdbx-btn", function () {
      box.hidden = !box.hidden;
      open.textContent = box.hidden ? "Edit presets" : "Hide presets";
      open.setAttribute("aria-expanded", String(!box.hidden));
      if (!box.hidden && !form) load();
    });
    open.setAttribute("aria-controls", box.id);
    open.setAttribute("aria-expanded", "false");
    row.toggle.parentNode.insertBefore(open, row.toggle);

    function load() {
      api.prefsPresetsRead().then(function (r) {
        if (failed(r)) { say("Unavailable: " + reason(r)); return; }
        take(r);
        if (!form) list();
      }, function (e) { say("Unavailable: " + errText(e)); });
    }
    function take(r) {
      res = r;
      onList(r);
    }
    // Runs one call; `done` when it worked, `stale` when the file is not what this page
    // showed: nothing was written then, and `res` is the list of now.
    function run(promise, what, done, stale) {
      busy = true;
      say("Saving...");
      function broke(why) { busy = false; say(what + why); }
      promise.then(function (r) {
        if (r && r.changed && Array.isArray(r.presets)) { busy = false; take(r); stale(); return; }
        if (failed(r)) { broke(reason(r)); return; }
        busy = false;
        say("");
        take(r);
        done();
      }, function (e) { broke(errText(e)); });
    }
    function list(focusName) {
      form = null;
      clear(body);
      if (res.problem) { body.appendChild(el("div", "cdbx-one", res.problem)); return; }
      var locked = !!res.lockedByJsonc, at = null;
      var ul = body.appendChild(el("ul", "cdbx-preset-list"));
      ul.setAttribute("aria-label", "Presets");
      res.presets.forEach(function (p, i) {
        var li = ul.appendChild(el("li", "cdbx-preset")), n = Array.from(p.text).length;
        var name = li.appendChild(el("span", "cdbx-preset-name", p.name));
        name.title = p.name;
        name.id = "cdbx-preset-" + i;
        li.appendChild(el("span", "cdbx-st", !p.text.trim() ? "clears the text" : n + (n === 1 ? " character" : " characters")));
        if (locked) return;
        var edit = li.appendChild(button("Edit", "cdbx-btn", function () { if (!busy) show(p.name, p.name, p.text); }));
        edit.setAttribute("aria-label", "Edit preset " + p.name);
        var del = li.appendChild(confirmButton("Delete", "Click again to delete", function () {
          if (busy) return;
          run(api.prefsPresetsDelete(p.name, p.text), "Could not delete the preset: ", function () {
            list("");
            toast("Preset deleted");
            // A name written twice into the file: the second one was left out until now.
            if (res.presets.some(function (q) { return q.name === p.name; })) say("Deleted. The file has another preset with this name; it is shown now.");
          }, function () {
            list("");
            say("Nothing was deleted: the presets were changed elsewhere in the meantime. This is the list of now.");
          });
        }));
        del.setAttribute("aria-describedby", name.id); // no label: its text changes
        if (p.name === focusName) at = edit;
      });
      if (!res.presets.length) body.appendChild(el("div", "cdbx-one", "No presets yet."));
      if (res.leftOut) {
        body.appendChild(el("div", "cdbx-one", res.leftOut + (res.leftOut === 1 ? " entry" : " entries") +
          " in the file cannot be used: no name or text, a name used twice, or over a limit."));
      }
      if (locked) return;
      var acts = body.appendChild(el("div", "cdbx-preset-acts"));
      var add = acts.appendChild(button("Add preset", "cdbx-btn", function () { if (!busy) show("", "", ""); }));
      acts.appendChild(button("Save current text as preset", "cdbx-btn", current));
      if (focusName !== undefined) (at || add).focus({ preventScroll: true });
    }
    // Reads the account's text into a new preset. Nothing is saved before Save preset.
    function current() {
      if (busy) return;
      busy = true;
      say("Reading your instructions...");
      readInstructions().then(function (r) {
        busy = false;
        if (!r.ok) { say("Could not read your instructions: " + r.error); return; }
        if (!r.text.trim()) { say("Your Instructions for Claude are empty."); return; }
        var has = res.presets.filter(function (p) { return p.text.replace(/\r\n?/g, "\n").trim() === r.text.replace(/\r\n?/g, "\n").trim(); })[0];
        if (has) { say("This text is saved already, as \"" + has.name + "\"."); return; }
        say("");
        show("", "", r.text);
      });
    }
    // was: the preset that is changed, "" for a new one.
    function show(was, name, text) {
      var wasText = text;
      form = {};
      clear(body);
      say("");
      function field(label, node, value) {
        body.appendChild(el("label", null, label)).appendChild(node);
        node.value = value;
        node.spellcheck = false;
        return node;
      }
      var nameIn = field("Name", el("input", "cdbx-input"), name), area = el("textarea", "cdbx-area");
      nameIn.type = "text";
      nameIn.maxLength = 2 * res.max.name;
      area.rows = 8;
      area.maxLength = 2 * res.max.text;
      field("Text (an empty one clears the instructions)", area, text);
      var acts = body.appendChild(el("div", "cdbx-preset-acts"));
      acts.appendChild(button("Save preset", "cdbx-btn", function () {
        if (busy) return;
        var now = nameIn.value.trim();
        run(api.prefsPresetsSave({ was: was, wasText: wasText, name: now, text: area.value }), "Could not save the preset: ", function () {
          list(now);
          toast("Preset saved");
        }, function () {
          // The form keeps what was typed; the next Save preset is a choice made knowingly.
          var is = res.presets.filter(function (p) { return p.name === was; })[0];
          if (was && !is) {
            was = "";
            say("Nothing was saved: this preset is no longer in the file. Save preset now adds it as a new one.");
          } else if (is && is.text !== wasText) {
            wasText = is.text;
            say("Nothing was saved: this preset was changed elsewhere in the meantime. Save preset now replaces that text, Cancel shows it.");
          } else say("Nothing was saved: the file was changed elsewhere in the meantime. Try again.");
        });
      }));
      acts.appendChild(button("Cancel", "cdbx-btn", function () { if (!busy) { say(""); list(was); } }));
      nameIn.focus({ preventScroll: true });
    }
  }

  function renderGithubAlertsRow(sec) {
    return sec.toggle({
      title: "GitHub alert callouts",
      sentence: "Shows notes and warnings written in GitHub style as colored boxes.",
      details: ["It covers quotes that start with [!NOTE], [!TIP], [!IMPORTANT], [!WARNING] or [!CAUTION]. Without it you see the marker as plain text. Open chats change at once."],
      keywords: "markdown alert note tip warning caution callout blockquote github admonition",
      ariaLabel: "GitHub alert callouts",
      read: "githubAlertsRead", write: "githubAlertsSet",
      hideIf: function (res) { return failed(res) && /Linux only/.test(reason(res)); },
      isOn: function (r) { return r.enabled === true; },
      writeArg: function (on) { return on; },
      errorPrefix: "Could not change alert rendering: ",
      toast: function (on) { return on ? "GitHub alert callouts enabled" : "Alert rendering restored"; }
    });
  }

  function renderGithubAlertIconsRow(sec) {
    return sec.toggle({
      title: "Alert icons",
      sentence: "Adds a small icon before the label of each colored box.",
      tags: ["Needs GitHub alert callouts"],
      details: ["Off shows the colored bar and the label only."],
      keywords: "markdown alert callout icon glyph label",
      ariaLabel: "Alert icons",
      read: "githubAlertIconsRead", write: "githubAlertIconsSet",
      hideIf: function (res) { return failed(res) && /Linux only/.test(reason(res)); },
      isOn: function (r) { return r.enabled === true; },
      writeArg: function (on) { return on; },
      errorPrefix: "Could not change alert icons: ",
      toast: function (on) { return on ? "Alert icons enabled" : "Alert icons off"; }
    });
  }

  // The first card of the gallery: no theme of ours, so Anthropic's own look.
  // Same entry, name and "" as the Ctrl+Shift+T gallery (js/theme_picker_page.html).
  var STOCK_THEME = { name: "", displayName: "Claude default",
    light: ["#faf9f5", "#141413", "#d97757"], dark: ["#262624", "#faf9f5", "#d97757"],
    sub: "Anthropic's own look, without a theme.",
    words: "claude default stock none original anthropic reset off no theme" };

  // `activeBackdrop` chooses the animated scene and frosted glass behind Chat,
  // Cowork and Code: "" (the active theme's own scene), "off" (solid surfaces) or
  // a scene id. `themeOverlay` merges one theme's tokens over whatever theme is
  // active; the matugen/pywal recipes drive it. Both are a select that applies on
  // change. `io`: { get: () -> { value, options, state, details } | null (no row),
  // set(value) -> the bridge's answer, said(value, state) -> toast, error, done(r) }.
  function themeSelectRow(section, spec, io) {
    var row = section.row(spec), now = { value: "" };
    row.show(false);
    function draw(saved) {
      return io.get(saved).then(function (s) {
        clear(row.aside);
        row.show(!!s);
        now = s || { value: "" };
        if (s) {
          row.setState(s.state);
          row.setDetails((s.details || []).concat(spec.details));
          row.control(selectBox(spec.title, s.options, s.value, function (value, box) {
            box.disabled = true;
            function broke(why) {
              box.disabled = false;
              box.value = now.value;
              toast(io.error + why, true);
            }
            io.set(value).then(function (r) {
              if (failed(r)) { broke(reason(r)); return; }
              draw(value).then(function () {
                // The new select takes over the focus of the one that was used.
                var next = row.aside.querySelector("select");
                if (next && document.activeElement === document.body) next.focus({ preventScroll: true });
                toast(io.said(value, now) + " - saved to " + (r.saved || "the config file"));
                io.done(r);
              });
            }, function (err) { broke(errText(err)); });
          }));
        }
        io.drawn(now);
      });
    }
    draw();
    return { value: function () { return now.value; }, refresh: function () { return draw(); } };
  }

  function themeBackdropRow(section, on) {
    if (typeof api.themesBackdrop !== "function" || typeof api.themesBackdrops !== "function" ||
        typeof api.themesSetBackdrop !== "function") return null;
    var GROUPS = { linux: "Linux scenes", gaming: "Gaming scenes" };
    return themeSelectRow(section, {
      title: "Animated backdrop",
      sentence: "Shows a moving scene behind Chat, Cowork and Code.",
      keywords: "scene svg frosted glass animation wallpaper",
      details: [
        "Follow theme uses the scene that belongs to the theme you picked; many themes have none.",
        "You can also pick any scene for your current colors, or turn backdrops off for solid surfaces. The surfaces in front of a scene are frosted glass."
      ]
    }, {
      get: function () {
        return Promise.all([api.themesBackdrop(), api.themesBackdrops()]).then(function (res) {
          var b = failed(res[0]) ? {} : res[0], list = !failed(res[1]) && Array.isArray(res[1].entries) ? res[1].entries : [];
          if (!list.length) return null;
          var value = typeof b.backdrop === "string" ? b.backdrop : "";
          var scene = list.filter(function (e) { return e.id === b.effective; })[0];
          var order = ["linux", "", "gaming"];
          function group(e) { return GROUPS[e.category] ? e.category : ""; }
          return {
            value: value,
            state: !value && scene ? scene.displayName || scene.id : "",
            details: scene && scene.blurb ? [scene.blurb] : [],
            options: [{ value: "", text: "Follow theme" }, { value: "off", text: "Off (solid surfaces)" }].concat(
              list.slice().sort(function (x, y) { return order.indexOf(group(x)) - order.indexOf(group(y)); }).map(function (e) {
                return { value: e.id, text: e.displayName || e.id, group: GROUPS[e.category] || "Animated scenes" };
              }))
          };
        }).then(null, function () { return null; });
      },
      set: function (value) { return api.themesSetBackdrop(value); },
      said: function (value, s) {
        if (value === "off") return "Backdrop off";
        if (!value) return "Backdrop follows the theme";
        return "Backdrop " + s.options.filter(function (o) { return o.value === value; }).map(function (o) { return o.text; }).concat(value)[0];
      },
      error: "Could not change the backdrop: ",
      drawn: on.drawn, done: on.done
    });
  }

  function themeOverlayRow(section, on) {
    if (typeof api.themesOverlay !== "function" || typeof api.themesOverlays !== "function" ||
        typeof api.themesSetOverlay !== "function") return null;
    return themeSelectRow(section, {
      title: "Overlay",
      sentence: "Lays the colors of a generated theme, for example from your wallpaper, over the theme you picked.",
      keywords: "matugen pywal wallust merge themeOverlay",
      details: [
        "Made for palettes that matugen, pywal or wallust write for you.",
        "While an overlay is on, the theme marked active below is not exactly what you see on screen. With Claude default an overlay has no effect."
      ]
    }, {
      // The engine reports the overlay in effect. With Claude default that is none,
      // so the one just saved is passed in and stays selected.
      get: function (saved) {
        return Promise.all([api.themesOverlay(), api.themesOverlays()]).then(function (res) {
          var value = (!failed(res[0]) && res[0].overlay) || saved || "";
          var list = !failed(res[1]) && Array.isArray(res[1].entries) ? res[1].entries : [];
          if (!value && !list.length) return null;
          var options = [{ value: "", text: "None" }].concat(list.map(function (e) {
            return { value: e.name, text: e.displayName || e.name };
          }));
          if (!options.some(function (o) { return o.value === value; })) options.push({ value: value, text: value });
          return { value: value, inUse: !failed(res[0]) && !!res[0].overlay, options: options };
        }).then(null, function () { return null; });
      },
      set: function (value) { return api.themesSetOverlay(value); },
      said: function (value, s) {
        if (!value) return "Overlay off";
        return "Overlay " + s.options.filter(function (o) { return o.value === value; }).map(function (o) { return o.text; }).concat(value)[0] +
          (s.inUse ? " on" : " waits for a theme");
      },
      error: "Could not change the overlay: ",
      drawn: on.drawn, done: on.done
    });
  }

  function renderThemes(panel, target) {
    var page = framePage(panel, {
      kind: "themes", target: target,
      lead: "Pick a color theme; it changes every open window at once.",
      about: [
        "Shown here: Claude's own look, the themes in this package and themes you made yourself.",
        "Colors apply at once. A theme's own loading animation needs a restart.",
        "Your own theme files are never changed or removed by this page."
      ]
    });
    var foot = page.footer({
      files: [{ label: "Your own themes", name: "themes-dir", path: "<userData>/themes.d", dir: true }],
      note: function (one) {
        return one ? "Your own overrides are in the same file. The two message box switches are saved in claude-desktop-extra.json." : "";
      }
    });

    var active = null, overlay = false, cards = [];
    function saved(r) { foot.setSaved(r.saved); repaint(panel); }

    var looks = page.section({ id: "looks", title: "Backdrop, overlay and message box" });
    var backdrop = themeBackdropRow(looks, { done: saved, drawn: function () { hint(); } });
    themeOverlayRow(looks, { done: saved, drawn: function (s) { overlay = !!s.inUse; mark(); } });
    var frost = [renderTransparentChatComposerRow(looks), renderFrostedReplyFieldRow(looks)].filter(Boolean);
    frost.forEach(function (t) { t.onState = function () { hint(); }; });

    var stock = page.section({ id: "stock", title: "Stock" });
    addCard(stock, STOCK_THEME, STOCK_THEME.words);
    // The card changes the theme only, as the gallery does. What is set apart from
    // the theme stays, and this line says so.
    var still = stock.body.appendChild(el("div", "cdbx-one cdbx-still"));
    function hint() {
      var on = frost.filter(function (t) { return t.isOn(); }).map(function (t) { return t.spec.title; });
      var scene = backdrop ? backdrop.value() : "";
      if (scene && scene !== "off") on.unshift("Animated backdrop");
      still.hidden = active !== "" || !on.length;
      still.textContent = still.hidden ? "" : "Still on: " + on.join(", ") + ". \"Reset this page\" below turns " +
        (on.length > 1 ? "them" : "it") + " off too.";
    }

    function addCard(section, entry, words) {
      if (!section.grid) section.grid = section.body.appendChild(el("div", "cdbx-grid"));
      var node = button("", "cdbx-card", function () { apply(entry); });
      var dots = node.appendChild(el("div", "cdbx-dots"));
      dots.setAttribute("aria-hidden", "true");
      [entry.light || [], entry.dark || []].forEach(function (colors, i) {
        if (i && colors.length && dots.firstChild) dots.appendChild(el("span", "cdbx-dots-sep"));
        colors.forEach(function (color) { dots.appendChild(el("span", "cdbx-dot")).style.background = color; });
      });
      node.appendChild(el("div", "cdbx-cardname", entry.displayName));
      if (entry.sub) node.appendChild(el("div", "cdbx-cardsub", entry.sub));
      cards.push({ name: entry.name, node: node, badge: null });
      section.item(node, words, section.grid);
    }
    function mark() {
      cards.forEach(function (c) {
        var on = c.name === active;
        c.node.classList.toggle("cdbx-on", on);
        c.node.setAttribute("aria-pressed", String(on));
        if (c.badge) c.badge.remove();
        c.badge = on ? c.node.appendChild(el("div", "cdbx-badge", overlay && c.name ? "Active + overlay" : "Active")) : null;
      });
      hint();
    }
    function apply(entry) {
      var broke = "Could not apply " + entry.displayName + ": ";
      api.themesApply(entry.name).then(function (res) {
        if (failed(res)) { toast(broke + reason(res), true); return; }
        active = entry.name;
        mark();
        if (backdrop) backdrop.refresh();
        saved(res);
        toast((entry.name ? "Applied " + entry.displayName : "Claude's own look is back") + " - saved to " + (res.saved || "the config file"));
      }, function (err) { toast(broke + errText(err), true); });
    }
    function unavailable(why) {
      stock.remove();
      page.wait("Themes are unavailable: " + why, true);
    }

    page.wait("Loading themes...");
    api.themesList().then(function (result) {
      if (failed(result)) { unavailable(reason(result)); return; }
      page.wait(null);
      // Which of the two files a click writes depends on what is on disk.
      foot.setSaved(result.savePath || result.configPath);
      active = result.active || "";
      THEME_SECTIONS.forEach(function (s) {
        var list = result.entries.filter(function (e) { return themeBucket(e) === s.key; });
        if (!list.length) return;
        var section = page.section({ id: s.key, title: s.label });
        list.sort(function (a, b) {
          var an = themeName(a), bn = themeName(b);
          return an < bn ? -1 : an > bn ? 1 : 0;
        }).forEach(function (e) {
          addCard(section, e, [e.displayName, e.name, e.category, s.label, e.category === "linux" ? "distro distros" : "", e.backdrop, e.blurb].join(" "));
        });
      });
      mark();
    }, function (err) { unavailable(errText(err)); });
  }

  // --- community features panel --------------------------------------------
  // Only our own switches live here; Anthropic's own flags are a nav entry of
  // their own. All apply live except the rows with a Restart tag (restartOwed):
  // frame, controls overlay and native titlebar are BrowserWindow constructor
  // options with no live setter on Electron 44, and the transcript limits and
  // non-Anthropic models are read once at startup.

  // Five sections, in this order. A group's `items` are row renderers or one
  // nested group (the Pull requests subheading under Code). `id` is the deep
  // link name of the section (SECTIONS).
  var FEATURE_GROUPS = [
    { id: "chat", title: "Chat", items: [
      renderAutoReadRow,
      renderChatExportRow,
      renderPrefsPresetsRow,
      renderTransparentChatComposerRow,
      renderFrostedReplyFieldRow,
      renderGithubAlertsRow,
      renderGithubAlertIconsRow
    ] },
    { id: "code", title: "Code", items: [
      renderSidebarSessionsRow,
      renderSystemInfoRow,
      renderModelFavoritesRow,
      renderFilesQuickOpenRow,
      renderTranscriptLimitsRow,
      renderCodeInstructionsRow,
      renderSessionStartAlwaysAllowRow,
      renderJiraTrackerRow,
      { title: "Pull requests", items: [
        renderAutoFixAuthorRow,
        renderAutoFixMergeReadyRow,
        renderAutoArchiveGraceRow
      ] }
    ] },
    { id: "app", title: "App and window", items: [
      renderWindowControlsRow,
      renderNativeTitlebarRow,
      renderWindowTransparencyRow,
      renderTrayIconRow,
      renderThemePickerRow,
      renderCustomShortcutsRow,
      renderDevToolsRow
    ] },
    { id: "models", title: "Models and 3P", items: [
      renderCustomModelsRow,
      renderAllowNonAnthropicModelsRow
    ] },
    { id: "computer-use", title: "Computer Use", items: [
      renderCuEscapeAbortRow
    ] }
  ];

  function renderFeatures(panel, target) {
    var page = framePage(panel, {
      kind: "features", target: target,
      lead: "Extra features from this package; everything is optional and changes at once unless a row says Restart.",
      about: [
        "None of these switches is part of Anthropic's own app. Switching one off brings back Claude's normal behavior for that part.",
        "Rows marked Restart are read once when Claude starts."
      ]
    });
    page.footer();
    // A row renderer answers nothing when the bridge half of it is missing
    // (older preload, newer page); a toggle handle is kept for the window rows.
    var handles = [];
    FEATURE_GROUPS.forEach(function (group) {
      var sec = page.section({ id: group.id, title: group.title });
      function add(item) {
        if (typeof item !== "function") {
          sec.sub(item.title);
          item.items.forEach(add);
          return;
        }
        var h = item(sec);
        if (h && h.spec && h.hold) handles.push(h);
      }
      group.items.forEach(add);
      if (!page.rows.some(function (r) { return r.section === sec; })) sec.remove();
    });
    // The two Window rows are three mutually exclusive modes, so they are the
    // one pair here that cannot report itself row by row.
    linkWindowRows(handles);
    followChatRows(page, handles.filter(function (h) { return h.spec.chatSwitch; }));
    if (!page.rows.length) page.wait("No community features are available in this build - reinstall to pick them up.");
  }

  // --- models: Anthropic-compatible endpoints in the Code picker -------------
  // The editor behind the "Custom models" switch of the Community page: the
  // providers (endpoint + key) and the models each one serves. Everything the
  // panel writes goes to claude-desktop-extra.json, except the key, which the
  // main side keeps in a 0600 secrets file and never sends back here - the
  // field is write-only, like the Deployment panel's credentials. A provider
  // that lives in the hand-edited .jsonc is shown locked.
  var EFFORT_LEVELS = ["low", "medium", "high", "xhigh", "max"];

  // The "Custom models" switch is on this page and on the Community page: one
  // spec, so both show the same switch and state. `where` is the page ("models"
  // or anything else), which decides the sentence; `more` overrides fields.
  var CM_3P = "Custom models do not work in 3P mode";
  // Main's word for what keeps them off (blockedFor in js/custom_models_main.js). The
  // address and the file it found come only with the switch on, as `routing.reason`.
  var CM_BLOCKED = {
    env: "Claude's own environment already sends Code sessions to another gateway or cloud provider; unset that before you start Claude",
    settings: "Your Claude Code settings file already sends Code sessions to another gateway or cloud provider; remove that from its \"env\" section"
  };
  function customModelsRowSpec(where, more) {
    var here = where === "models";
    return Object.assign({
      title: "Custom models",
      sentence: here ? "Lists the models below in the Code tab's model picker."
        : "Adds models from other providers to the Code tab's model picker, paid with your own key.",
      details: here ? [
        "While this is on, the requests of the Code tab pass through a small forwarder inside the app: requests for these models go to their provider, all others go on to Anthropic unchanged.",
        "Off: nothing on this page is used, and your providers are kept.",
        "Reload the Code tab to see new models in the picker; open sessions keep running."
      ] : ["Works with providers that speak Anthropic's API, for example OpenRouter, DeepSeek or your own gateway. The picker shows a change after the Code tab reloads.",
        "Set up providers and models in Settings > Extra > Models."],
      links: here ? null : [{ text: "Settings > Extra > Models", kind: "models" }],
      keywords: here ? "forwarder routing on off picker" : "endpoint subscription routing gateway picker reload reopen",
      ariaLabel: "list custom Anthropic-compatible models in the Code model picker",
      read: "customModelsRead",
      write: "customModelsSet",
      isOn: function (res) { return res.enabled === true; },
      // The read answers a model count per provider, the configuration a list.
      state: function (on, res) {
        if (res && res.blocked && res.blocked.kind === "3p") return "not available in 3P mode";
        if (!res || res.configured !== true) return "no model yet";
        var list = res.providers || [];
        var n = typeof res.models === "number" ? res.models : 0;
        var used = list.filter(function (p) { return p && (Array.isArray(p.models) ? p.models.length : p.models); }).length;
        var what = n + " model" + (n === 1 ? "" : "s") + ", " + used + " provider" + (used === 1 ? "" : "s");
        var noKey = here ? [] : list.filter(function (p) { return p && p.keyOk === false; }).map(function (p) { return p.id; });
        if (noKey.length) what += " (no API key for " + noKey.join(", ") + ")";
        if (!on) return what + " configured, not in use";
        var rs = res.routing;
        return !rs || rs.ok ? what
          : what + (rs.starting ? ", listed once the local forwarder has started"
            // The reason: a notice on the Models page, here elsewhere.
            : ", not listed right now" + (here ? "" : " (" + (rs.reason || "the local forwarder is not running") + ")"));
      },
      writeArg: function (next) { return next; },
      // In 3P mode nothing of it runs; a switch that is on can still be put off.
      blockedBy: function (on, res) { return !on && res.blocked && res.blocked.kind === "3p" ? CM_3P : ""; },
      toast: function (next, r) {
        return next
          ? r && r.blocked ? "Custom models on, but not listed right now" : "Custom models on - reload the Code tab to see them in the picker"
          : here ? "Custom models off - open sessions stop routing now; the picker is stock again on the next reload"
            : "Custom models off - the picker is stock again on the next reload";
      },
      errorPrefix: "Could not change custom models: "
    }, more || {});
  }

  function renderModels(panel, target) {
    var links = [{ text: "Deployment", kind: "deploy" }];
    var page = framePage(panel, {
      kind: "models", target: target, links: links,
      lead: "Use models from other providers in Code sessions, next to Anthropic's and with your own key.",
      about: [
        "A session on one of these models talks to that provider with your key; everything else stays on your subscription. Sub-agents and workflows can use them too.",
        { h: "Limits" },
        { li: MODEL_LIMITS },
        { h: "When a change takes effect" },
        "A key, a model or a provider: at once, in open sessions too. New models in the picker: after the Code tab reloads. " +
          "Sub-agent types, the default sub-agent model, the small/fast model and the system prompt line: when a session opens. " +
          "A session opened while custom models were off needs reopening.",
        { h: "API keys" },
        "A key you type here is stored in custom-models/secrets.json in this profile, which only you can read, never in the two config files."
      ]
    });
    page.footer({
      files: [{ label: "Stored API keys", name: "custom-models-dir", path: "<userData>/custom-models", dir: true }],
      note: "This page never writes API keys into the two config files. A value in your own overrides wins and locks the control."
    });

    if (!api || typeof api.customModelsConfig !== "function") {
      page.wait("This build's preload does not expose the custom models bridge - reinstall to pick it up.", true);
      return;
    }

    page.wait("Reading the configuration...");
    var broke = function (why) { page.wait("The configuration is unavailable: " + why, true); };
    api.customModelsConfig().then(function (state) {
      if (failed(state)) { broke(reason(state)); return; }
      page.wait(null);
      drawModels(page, state);
    }, function (err) { broke(errText(err)); });
  }

  // Context sizes offered on the model form (js/custom_models_main.js
  // CONTEXT_MODES).
  var CONTEXT_LABELS = [
    ["1m", "1M - listed as claude-<id>[1m], under its plain name"],
    ["200k", "200k - listed as claude-<id>"],
    ["128k", "128k - listed as claude-<id>"],
    ["both", "both - two entries, \"<name>\" (200k) and \"<name> 1M\", like Sonnet and Opus"]
  ];
  var SHARED_CONTEXT_NOTE = "In a session, the smallest size among the custom models that are not listed as 1M is used for all of them.";
  var NO_KEY_REMOTE = "This endpoint is not on this computer: requests to it go out without a key.";

  // ---- Ollama context lines (issue #377) ------------------------------------
  // Ollama runs every model with a small default context unless the user
  // raises it; the app's requests are far larger, and the context cannot be
  // set per request. Measured 2026-12 on Ollama 0.40.21/0.40.22 - re-measure
  // when the app's prompts grow, and change the number and its wording together:
  //   a Code tab session on the Models-page route: about 47,000 tokens in its
  //     first request, so a context at or below OLLAMA_CODE_MIN is too small;
  //   3P mode: a Chat request about 15,000 tokens with Desktop home "no-vm"
  //     and about 32,000 with the default home, a Code session about 30,000,
  //     so a context below OLLAMA_3P_MIN is too small.
  var OLLAMA_CODE_MIN = 48000;
  var OLLAMA_CODE_REQUEST = "47,000";
  var OLLAMA_3P_MIN = 32000;
  var OLLAMA_3P_TOO_SMALL = " A context below 32,000 tokens is too small for this app: a Chat request is about 15,000 tokens with Desktop home \"no-vm\" and " +
    "about 32,000 with the default home, a Code session about 30,000. Ollama refuses longer prompts " +
    "(\"the prompt is longer than the context length\") or cuts them, and the answers stop making sense. " +
    "Raise the context in Ollama: start it with OLLAMA_CONTEXT_LENGTH=64000, or use a model copy made with " +
    "\"PARAMETER num_ctx\" and put its name in the Model list (Ollama recipe, step 2).";
  // 49152 -> "49,152", whatever the locale.
  function fmtTokens(n) {
    return String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  }
  function windowLabel(n) {
    return n >= 1000000 ? "1M" : Math.round(n / 1000) + "k";
  }
  function ollamaShown(name) { return String(name || "").replace(/:latest$/, ""); }
  function validOllamaContext(n) { return typeof n === "number" && isFinite(n) && n > 0; }
  // " 20% of the model runs on the CPU, ..." for a known share below 100 %.
  function ollamaCpuSentence(gpuPercent, subject) {
    if (typeof gpuPercent !== "number" || !isFinite(gpuPercent) || gpuPercent >= 100) return "";
    var cpu = Math.max(1, Math.round(100 - gpuPercent));
    return " " + cpu + "% of " + subject + " runs on the CPU, which slows every turn.";
  }
  // The Models page test line: {text, bad}. o is the test result's ollama
  // field ({context, gpuPercent, window}); without one the line is as before.
  function modelsTestText(id, r) {
    var head = "Provider " + id + " answered (" + r.model + ", HTTP " + r.status + ")";
    var o = r && r.ollama;
    if (!o || typeof o !== "object" || !validOllamaContext(o.context)) return { text: head, bad: false };
    var ctx = fmtTokens(o.context);
    var cpu = ollamaCpuSentence(o.gpuPercent, "the model");
    var win = validOllamaContext(o.window) ? o.window : 1000000;
    if (o.context <= OLLAMA_CODE_MIN) {
      return { bad: true, text: head + ", but Ollama runs it with a context of " + ctx + " tokens. " +
        "A Code session's own request is about " + OLLAMA_CODE_REQUEST + " tokens, so Ollama refuses or cuts the prompt at once or after a few turns. " +
        "Raise the context in Ollama: start it with OLLAMA_CONTEXT_LENGTH=64000 or more, or use a model copy made with " +
        "\"PARAMETER num_ctx\" (Ollama recipe, step 2)." + cpu };
    }
    if (o.context < win) {
      return { bad: true, text: head + ". Ollama runs it with a context of " + ctx + " tokens, less than the " +
        windowLabel(win) + " declared here: a long session reaches Ollama's limit before the app compacts the " +
        "conversation. Raise the context in Ollama or keep sessions short." + cpu };
    }
    return { bad: false, text: head + ". Ollama runs it with a context of " + ctx + " tokens." + cpu };
  }
  // The Deployment page line under "Gateway base URL": {text, bad}, or null
  // (not Ollama, or no answer: nothing is shown).
  function deployOllamaText(o) {
    if (!o || typeof o !== "object" || typeof o.version !== "string" || !o.version || !Array.isArray(o.models)) return null;
    var models = o.models.filter(function (m) { return m && typeof m.name === "string" && validOllamaContext(m.context); });
    var text = "Ollama " + o.version + " answers at this address.";
    if (!models.length) {
      return { bad: false, text: text + " No model is loaded right now: send a first message, then use \"Check again\" to see the context it runs with." };
    }
    if (models.length === 1) {
      text += " Loaded now: " + ollamaShown(models[0].name) + " with a context of " + fmtTokens(models[0].context) + " tokens.";
    } else {
      text += " Loaded now: " + models.map(function (m) {
        return ollamaShown(m.name) + " (" + fmtTokens(m.context) + ")";
      }).join(", ") + ".";
    }
    var bad = models.some(function (m) { return m.context < OLLAMA_3P_MIN; });
    if (bad) text += OLLAMA_3P_TOO_SMALL;
    models.forEach(function (m) {
      text += ollamaCpuSentence(m.gpuPercent, models.length === 1 ? "the model" : ollamaShown(m.name));
    });
    return { bad: bad, text: text };
  }
  var MODEL_LIMITS = [
    "Custom models run only in Code sessions on this computer - not in Chat, SSH, WSL or Cowork sessions. To run Chat and Cowork on your own models, use third-party inference" + (navItemOf("deploy") ? " (Deployment)" : "") + "; it replaces the claude.ai login for this profile.",
    "A Code session has either custom models or Remote Control. Turning Remote Control on in a session on a Claude model restarts it without custom models; its background shell commands stop. A session on a custom model cannot turn it on.",
    "Programs started inside a Code session (shell commands, hooks, MCP servers) can reach the local forwarder and use these providers.",
    "Custom models that are not listed as 1M share one context size per session: the smallest one declared."
  ];
  // localhost (also "localhost."), 127.0.0.0/8 and [::1] - the same rule as
  // loopbackUrl() in js/custom_models_main.js.
  function loopbackUrl(u) {
    var h;
    try { h = new URL(String(u)).hostname.toLowerCase(); } catch (e) { return false; }
    h = h.replace(/\.$/, "");
    return h === "localhost" || h === "[::1]" || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(h);
  }
  function drawModels(page, state) {
    // The last state drawn, for messages that depend on the switch.
    var lastState = state, sections = [], fieldCount = 0;
    function offHint() {
      return lastState && lastState.configured && !lastState.enabled ? " - turn custom models on above to list it" : "";
    }
    // Every write comes back with the fresh state, so the page simply
    // redraws from what the main side reports rather than patching the DOM.
    function refresh(res) {
      if (failed(res)) { toast("Could not save: " + reason(res), true); return false; }
      lastState = res;
      if (page.live()) draw(res);
      return true;
    }
    function call(name) {
      var args = Array.prototype.slice.call(arguments, 1);
      return api[name].apply(api, args).then(refresh, function (err) {
        toast("Could not save: " + errText(err), true);
        return false;
      });
    }

    // The window a provider's preset states, if it states one (the hint under
    // the model form's Context window says where the default comes from).
    function presetContext(p, st) {
      var pr = p.preset && (st.presets || []).filter(function (x) { return x.id === p.preset; })[0];
      return pr && pr.context ? pr.context : "";
    }

    function section(o) {
      var sec = page.section(o);
      sections.push(sec);
      return sec;
    }
    // A row, or a card's row, whose Details stay open over a redraw.
    function keyed(at, key, spec, host) { return at.row(Object.assign({ key: key }, spec), host); }

    function draw(st) { page.keep(function () { drawState(st); }); }
    function drawState(st) {
      sections.forEach(function (s) { s.remove(); });
      sections = [];
      var providers = st.providers || [];

      // Why the models are not listed, when the switch is on and they are not.
      var rs = st.routing;
      // Something that keeps them off for every session is said before that, too.
      var off = st.blocked;
      page.notice("routing", off && off.kind === "3p" ? {
        tone: "warn", title: CM_3P,
        text: "Your 3P provider serves every model here" + (navItemOf("deploy") ? "; choose them in Deployment" : "") + ". You can edit this page and use Test and " +
          "Fetch models, but no session uses these models.",
        links: [{ text: "Deployment", kind: "deploy" }]
      } : off || (st.enabled && rs && !rs.ok && !rs.starting) ? {
        tone: "warn", title: "These models are not listed right now",
        text: (st.enabled && rs && rs.reason || (off && (CM_BLOCKED[off.kind] || "Another gateway is configured")) || "the local forwarder is not running") + "."
      } : null);

      // --- the switch: the Community row, drawn here too ----------------------
      var main = section({ id: "status", title: "Custom models", count: false });
      var sw = main.toggle(customModelsRowSpec("models", {
        read: "customModelsConfig", ariaLabel: "custom models in the Code model picker",
        settled: function () {
          api.customModelsConfig().then(function (res) { if (!failed(res)) refresh(res); }, function () {});
        }
      }));
      if (sw) {
        sw.row.node.classList.add("cdbx-models-status");
        sw.toggle.classList.add("cdbx-models-switch");
        if (!st.configured) sw.block("Add a provider and a model first");
        if (st.configured && !st.lockedByJsonc) {
          // The picker is drawn from the page's bootstrap: a new model shows up
          // there after a reload of the Code tab (the routing itself is live).
          var reload = button("Reload the Code tab", "cdbx-btn cdbx-models-reload", function () {
            // Close the settings dialog first (Escape, as the user would), or the
            // reloaded page opens it again on its first section.
            try { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", keyCode: 27, bubbles: true, cancelable: true })); } catch (e) {}
            // Cancelable: the DOM tests listen and stop the real reload.
            if (!document.dispatchEvent(new CustomEvent("cdbx:reload", { cancelable: true }))) return;
            setTimeout(function () {
              try { window.location.reload(); } catch (e) { toast("Could not reload: " + errText(e), true); }
            }, 120);
          });
          reload.title = "Reloads this page so the model picker lists the current models. Open sessions keep running.";
          sw.row.aside.insertBefore(reload, sw.toggle);
        }
      }

      // --- providers ----------------------------------------------------------
      var list = section({ id: "providers", title: "Providers", count: false });
      if (!providers.length) list.item(el("div", "cdbx-empty", "None yet."), null, null, false);
      providers.forEach(function (p) { providerCard(list, p, st); });
      var more = keyed(list, "add-more", {
        title: "Add more",
        sentence: "Get the provider's model list, or type a model or provider yourself.",
        details: ["Fetch models asks the provider which models it serves; you tick the ones you want."],
        keywords: "add a provider new endpoint"
      });
      // the form opens under the row, like Add a model
      more.control(button("Add a provider", "cdbx-btn cdbx-models-add-provider", function () {
        if (list.body.querySelector(".cdbx-models-form-provider-new")) return;
        var f = providerForm(null, st);
        f.classList.add("cdbx-models-form-provider-new");
        list.body.insertBefore(f, more.node.nextSibling);
      }));

      var back = section({ id: "background", title: "Background work" });
      // Every configured model, then the Anthropic ones when the slot takes them.
      function choices(first, anthropic, filter) {
        var out = [{ value: "", text: first }];
        providers.forEach(function (p) {
          p.models.forEach(function (m) {
            if (!filter || filter(m)) out.push({ value: m.alias, text: p.id + " / " + m.name });
          });
        });
        if (anthropic) (st.anthropicModels || []).forEach(function (m) { out.push({ value: m.id, text: "Anthropic / " + m.name }); });
        return out;
      }
      function pick(o) {
        var row = keyed(back, o.cls, o.row);
        var sel = selectBox(o.row.title, o.options, o.value, function (value, s) {
          s.disabled = true;
          call(o.write, value).then(function (okd) {
            if (okd) toast(value ? o.to + s.options[s.selectedIndex].textContent : o.back);
            else s.disabled = false;
          });
        });
        if (sel.value !== o.value) sel.value = "";
        sel.classList.add(o.cls);
        sel.disabled = !!o.locked;
        if (o.locked) sel.title = "Set in your overrides file";
        row.lock(!!o.locked);
        row.control(sel);
        return row;
      }
      // The CLI answers every web search with a separate one-tool request to a
      // small Anthropic model, whatever the session's model. This picks the
      // model that request goes to instead - or leaves it to Anthropic.
      var web = pick({
        cls: "cdbx-models-websearch", write: "customModelsWebSearchSet",
        row: {
          title: "Web search model", sentence: "The model that runs web searches in Code sessions.",
          details: ["Every web search is a separate request to a small Anthropic model. You can send it to one of your models, or to another Claude model. Only models with the web search tool are offered. A change applies at once, in open sessions too."],
          keywords: "websearch search tool"
        },
        options: choices("Anthropic's default", true, function (m) { return m.webSearch !== false; }),
        value: st.webSearch || "", locked: st.webSearchLocked,
        to: "Web searches now go to ", back: "Web searches back on Anthropic's default"
      });
      if (st.searchConflict) web.below(el("div", "cdbx-note cdbx-models-warn", st.searchConflict));
      // The CLI's ANTHROPIC_SMALL_FAST_MODEL slot: WebFetch page synthesis, the
      // mid-turn intent classifier and, with no web search model, the web search.
      pick({
        cls: "cdbx-models-smallfast", write: "customModelsSmallFastSet",
        row: {
          title: "Small / fast model", sentence: "The model for light background work, such as summarizing web pages.",
          details: ["It also runs the classifier during a turn, and web searches when no web search model is set. A custom model keeps this work off your subscription. A change applies when a session opens."],
          keywords: "haiku webfetch classifier subscription"
        },
        options: choices("Anthropic's default", true),
        value: (st.smallFastModel || "").replace(/\[1m\]$/, ""), locked: st.smallFastModelLocked,
        to: "Small/fast work now goes to ", back: "Small/fast work back on Anthropic's default"
      });
      // Each model is also a sub-agent type Claude launches by name (its row
      // says which; the model form edits it). This is the model of the
      // sub-agents that name none; handed to the CLI when a session opens.
      pick({
        cls: "cdbx-models-subagent", write: "customModelsSubagentSet",
        row: {
          title: "Default sub-agent model", sentence: "The model for helpers that Claude starts without naming a model.",
          details: ["This covers Claude Code's general-purpose and Plan types and a workflow's agent() without a model. Explore always uses the session's model. Every model above is also a sub-agent type that Claude can start by name. A change applies when a session opens."],
          keywords: "subagent workflow plan explore general-purpose"
        },
        options: choices("Claude Code's default", false),
        value: (st.subagentModel || "").replace(/\[1m\]$/, ""), locked: st.subagentModelLocked,
        to: "New sessions run unnamed sub-agents on ", back: "Unnamed sub-agents back on Claude Code's default"
      });

      function flag(o) {
        var row = keyed(back, o.cls, o.row);
        var box = row.control(el("button", "cdbx-switch " + o.cls));
        box.type = "button";
        box.setAttribute("role", "switch");
        box.setAttribute("aria-checked", String(o.on));
        box.setAttribute("aria-label", o.aria);
        box.disabled = !!o.locked;
        if (o.locked) box.title = "Set in your overrides file";
        row.lock(!!o.locked);
        row.setState(o.on ? "On" : "Off");
        box.addEventListener("click", function () {
          if (isBusy(box)) return;
          setBusy(box, true);
          var want = box.getAttribute("aria-checked") !== "true";
          call(o.write, want).then(function (okd) {
            if (okd) toast(want ? o.to : o.back);
            else setBusy(box, false);
          });
        });
      }
      var told = ["The line names the ids, the sub-agent types and how to use them in the Agent tool and in workflows. Without it Claude knows only what your CLAUDE.md says."];
      if (st.announce && st.announceText) told.push(el("div", "cdbx-note cdbx-models-announce", st.announceText));
      flag({
        cls: "cdbx-models-announce-box", write: "customModelsAnnounceSet", on: st.announce !== false, locked: st.announceLocked,
        aria: "tell Claude about custom models in the system prompt",
        row: {
          title: "Tell Claude about custom models",
          sentence: "Adds one line to new Code sessions so that Claude knows these models exist.",
          details: told, keywords: "announce system prompt CLAUDE.md"
        },
        to: "New sessions are told about the custom models", back: "New sessions are not told - CLAUDE.md is on its own"
      });
      // A Code session has custom models or Remote Control, never both. Off
      // (default): upstream behavior. On: the app's own "Remote Control on by
      // default" wins for new sessions on a Claude model.
      flag({
        cls: "cdbx-models-prefer-rc-box", write: "customModelsPreferRemoteControlSet",
        on: st.preferRemoteControl === true, locked: st.preferRemoteControlLocked,
        aria: "prefer Remote Control in new sessions",
        row: {
          title: "Prefer Remote Control in new sessions",
          sentence: "Starts new sessions on a Claude model without custom models, so that Remote Control can connect.",
          details: ["A Code session has either custom models or Remote Control. It works together with the app's own setting \"Remote Control on by default\". Sessions you start on a custom model keep custom models."],
          keywords: "phone mobile"
        },
        to: "New sessions on a Claude model start without custom models, for Remote Control", back: "New sessions start with custom models"
      });
    }

    // Where the key of provider p is, or that there is none.
    function keyInfo(p, st) {
      if (p.keyNotNeeded === true || (p.noKey && p.keySource === "none")) {
        return { state: "No key needed", text: "API key: not needed." };
      }
      if (!p.keyOk) {
        return { state: "Key missing", text: "API key: MISSING - sessions on these models fail until one is set.",
          caution: "Sessions on these models fail until a key is set." };
      }
      var secrets = (st.paths && st.paths.secrets) || "custom-models/secrets.json";
      return ({
        value: { state: "Key in the config file", text: "API key: in the config file." },
        env: { state: "Key from the environment", text: "API key: from the environment." },
        file: { state: "Key from a key file", text: "API key: from a key file." }
      })[p.keySource] || { state: "Key stored",
        text: "The key is stored in " + secrets + ", which only you can read, never in the files at the end of this page." +
          (p.locked ? "" : " Remove also deletes the stored key.") };
    }

    function providerCard(sec, p, st) {
      var group = sec.card("cdbx-models-card" + (p.locked ? " cdbx-models-locked" : "")), card = group.node;
      var key = keyInfo(p, st);
      var shadowed = p.shadowed && p.shadowed.length ? shadowedNote(p) : null;
      var details = [key.text, "Effort levels: " + (p.effort || []).join(", ") + "."];
      if (p.sessionHeader) details.push("Session header: " + p.sessionHeader + ".");
      // What else goes out with the requests, set in the file or by the
      // preset: names only, the values never reach this page.
      var sent = [];
      [["header", p.headerNames, "request"], ["body field", p.extraBody, "model request"]].forEach(function (x) {
        if (Array.isArray(x[1]) && x[1].length) sent.push(x[0] + (x[1].length === 1 ? " " : "s ") + x[1].join(", ") + " with every " + x[2]);
      });
      if (sent.length) details.push(el("p", "cdbx-models-sent", "Also sent to this provider: " + sent.join("; ") + "."));
      if (p.native) {
        details.push("Anthropic's API on your API credit: the CLI's requests go as they are (prompt caching kept), " +
          "Claude models listed as claude-" + p.id + "-<model> next to the subscription's.");
      }
      if (p.locked) details.push("This provider and its models are edited in claude-desktop-extra.jsonc, not here.");
      if (shadowed) details.push(shadowed);
      var row = keyed(group, "provider:" + p.id, {
        title: p.id, sentence: p.baseUrl, details: details,
        // Keyless, but not on this machine: say what that means.
        caution: key.caution || (shadowed ? "Some models are skipped; see Details." : p.noKeyRemote ? NO_KEY_REMOTE : ""),
        keywords: "provider api key endpoint base url"
      });
      row.setState(key.state, !!key.caution);
      row.lock(!!p.locked);

      // The result of the last test, on the card itself: a toast alone is
      // gone in seconds and sits far from the button.
      var testLine = row.below(el("div", "cdbx-note cdbx-models-testline"));
      testLine.hidden = true;
      function showTest(text, bad) {
        testLine.textContent = text;
        testLine.className = "cdbx-note cdbx-models-testline" + (bad ? " cdbx-models-warn" : "");
        testLine.hidden = false;
        toast(text, bad);
      }
      var test = row.control(button("Test", "cdbx-clear", function () {
        // Never a silent button: what is missing is said instead.
        if (!p.keyOk) { showTest("Provider " + p.id + ": no API key - edit the provider and paste one", true); return; }
        if (!p.models.length) { showTest("Provider " + p.id + ": add a model first (test sends a minimal request to the first model)", true); return; }
        test.disabled = true;
        test.textContent = "Testing...";
        api.customModelsTest(p.id).then(function (r) {
          test.disabled = false;
          test.textContent = "Test";
          if (failed(r)) showTest("Provider " + p.id + ": " + reason(r), true);
          else { var tt = modelsTestText(p.id, r); showTest(tt.text, tt.bad); }
        }, function (err) {
          test.disabled = false;
          test.textContent = "Test";
          showTest("Provider " + p.id + ": " + errText(err), true);
        });
      }));
      test.title = "Send a minimal request to the first model" + (p.keyNotNeeded === true || (p.noKey && p.keySource === "none") ? " (no key needed)" : " with the stored key");
      if (!p.locked) {
        row.control(button("Edit", "cdbx-clear", function () {
          if (card.querySelector(".cdbx-models-form-provider")) return;
          var f = providerForm(p, st);
          f.classList.add("cdbx-models-form-provider");
          card.insertBefore(f, row.node.nextSibling);
        }));
        var del = row.control(confirmButton("Remove", "Click again to remove", function () {
          call("customModelsProviderDelete", p.id).then(function (okd) {
            if (okd) toast("Provider " + p.id + " removed");
          });
        }));
        del.title = "Removes the provider, its models and its stored key";
      }

      // models of this provider
      var list = card.appendChild(el("div", "cdbx-models-list"));
      if (!p.models.length) list.appendChild(el("div", "cdbx-empty", "No model yet - the provider is idle until one is added."));
      p.models.forEach(function (m) { modelRow(group, p, m, list); });
      if (!p.locked) {
        var actions = card.appendChild(el("div", "cdbx-models-actions cdbx-models-card-actions"));
        // The provider's own list: tick what to add. Effort levels follow the
        // preset's knowledge when there is any; detect covers the rest.
        var fetchBtn = actions.appendChild(button("Fetch models", "cdbx-btn", function () {
          if (!p.keyOk) { toast("Provider " + p.id + ": no API key - edit the provider and paste one before fetching its models", true); return; }
          var old = card.querySelector(".cdbx-models-fetched");
          if (old) old.remove();
          fetchBtn.disabled = true;
          fetchBtn.textContent = "Fetching...";
          api.customModelsModelsList(p.id).then(function (r) {
            fetchBtn.disabled = false;
            fetchBtn.textContent = "Fetch models";
            if (failed(r)) { toast("Could not list models: " + reason(r), true); return; }
            card.insertBefore(fetchedList(p, r), actions);
          }, function (err) {
            fetchBtn.disabled = false;
            fetchBtn.textContent = "Fetch models";
            toast("Could not list models: " + errText(err), true);
          });
        }));
        fetchBtn.title = "Ask the provider which models it serves";
        actions.appendChild(button("Add a model", "cdbx-btn cdbx-models-add", function () {
          if (card.querySelector(".cdbx-models-form-model-new")) return;
          var f = modelForm(p, null);
          f.classList.add("cdbx-models-form-model-new");
          card.insertBefore(f, actions);
        }));
      }
    }

    // Models skipped because even under this provider's prefix they would
    // be listed with one of Anthropic's own ids (a provider named "opus"):
    // they are not in the list, so they are named here, with a way to drop
    // them from the file.
    function shadowedNote(p) {
      var one = p.shadowed.length === 1;
      var sh = el("div", "cdbx-models-warn cdbx-models-shadowed", "Skipped: " + p.shadowed.join(", ") +
        " - listed under this provider's id, " + (one ? "it" : "they") + " would still carry one of Anthropic's own " +
        "model ids and take those sessions away from your subscription. Give the provider another id" +
        (p.locked ? " in claude-desktop-extra.jsonc." : ", or remove " + (one ? "it" : "them") + "."));
      if (!p.locked) {
        sh.appendChild(button(one ? "Remove it" : "Remove them", "cdbx-clear", function () {
          var chain = Promise.resolve(true);
          p.shadowed.forEach(function (id) {
            chain = chain.then(function (okd) { return okd ? call("customModelsModelDelete", p.id, id) : false; });
          });
          chain.then(function (okd) { if (okd) toast("Removed " + p.shadowed.join(", ") + " from " + p.id); });
        }));
      }
      return sh;
    }

    function modelRow(group, p, m, host) {
      var listed = Array.isArray(m.listedAs) && m.listedAs.length ? m.listedAs.join(" and ") : m.alias;
      var text = (m.thinking ? "Default effort " + m.effortDefault : "No thinking") + ", " +
        (m.vision ? "images" : "no images") + ", " + (m.webSearch === false ? "no web search tool" : "web search tool") + ". " +
        (m.agent === false ? "No sub-agent type." : "Claude can start it as the sub-agent type " + (m.agentName || "?") + ".");
      var details = [text];
      if (m.name !== m.id && m.name.indexOf(m.id + " (") !== 0) details.push("Model id: " + m.id + ".");
      if (m.badge) details.push("Badge: \"" + m.badge + "\".");
      var row = keyed(group, "model:" + p.id + "/" + m.id, {
        title: m.name, indent: true, sentence: "In the picker as " + listed + ".", details: details,
        keywords: p.id + " " + m.id + " model"
      }, host);
      row.setState(m.context === "1m" ? "1M context" : m.context === "both" ? "200k and a 1M twin" : (m.context || "200k") + " context");
      if (p.locked) return;
      row.control(button("Edit", "cdbx-clear", function () {
        if (row.node.nextSibling && row.node.nextSibling.classList.contains("cdbx-models-form")) return;
        host.insertBefore(modelForm(p, m), row.node.nextSibling);
      }));
      row.control(button("Remove", "cdbx-clear", function () {
        call("customModelsModelDelete", p.id, m.id).then(function (okd) {
          if (okd) toast("Model " + m.id + " removed from " + p.id);
        });
      }));
    }

    // The checklist of a provider's fetched models; already-configured ones
    // are shown ticked and disabled.
    function fetchedList(p, r) {
      var box = el("div", "cdbx-models-fetched");
      box.appendChild(el("div", "cdbx-note", r.models.length + " model" + (r.models.length === 1 ? "" : "s") +
        " listed by " + r.source + ". Tick the ones to add."));
      if (r.hidden && r.hidden.length) {
        box.appendChild(el("div", "cdbx-note", r.hidden.length + " not listed: " + r.infoSource +
          " says they are not chat models (" + r.hidden.slice(0, 10).map(function (x) { return x.id + ": " + x.mode; }).join(", ") +
          (r.hidden.length > 10 ? ", ..." : "") + ")."));
      }
      var have = Object.create(null);
      p.models.forEach(function (m) { have[m.id] = true; });
      var boxes = [];
      // A gateway lists hundreds: a filter narrows the checklist by id or name.
      var filter = null;
      if (r.models.length > 12) {
        filter = input("text", "", "Filter (e.g. qwen, glm)");
        filter.setAttribute("aria-label", "Filter the models of " + p.id);
        filter.className = "cdbx-input cdbx-models-filter";
        box.appendChild(filter);
      }
      r.models.forEach(function (m) {
        var lab = el("label", "cdbx-models-level");
        var cb = checkbox(!!have[m.id]);
        cb.disabled = !!have[m.id];
        cb.value = m.id;
        lab.appendChild(cb);
        lab.appendChild(document.createTextNode(" " + m.id + (m.name && m.name !== m.id ? " (" + m.name + ")" : "") +
          (m.context === "1m" ? " - 1M" : "") + (have[m.id] ? " - added" : "")));
        box.appendChild(lab);
        boxes.push({ cb: cb, m: m, lab: lab });
      });
      if (filter) filter.addEventListener("input", function () {
        var q = filter.value.trim().toLowerCase();
        boxes.forEach(function (b) {
          b.lab.hidden = !!q && (b.m.id + " " + (b.m.name || "")).toLowerCase().indexOf(q) === -1;
        });
      });
      var act = el("div", "cdbx-models-actions");
      var addSel = el("button", "cdbx-btn", "Add selected");
      addSel.type = "button";
      addSel.addEventListener("click", function () {
        var picked = boxes.filter(function (b) { return b.cb.checked && !b.cb.disabled; }).map(function (b) { return b.m; });
        if (!picked.length) { toast("Tick at least one model", true); return; }
        addSel.disabled = true;
        var chain = Promise.resolve(null);
        picked.forEach(function (m) {
          chain = chain.then(function () {
            var payload = { id: m.id, name: m.name && m.name !== m.id ? m.name : "" };
            if (m.context) payload.context = m.context; // the listing's context length, when it states one
            if (m.vision === false) payload.vision = false; // the listing or the gateway's model info says no images
            if (m.thinking === false) payload.thinking = false; // ... or no reasoning
            return api.customModelsModelSet(p.id, payload);
          });
        });
        chain.then(function (last) {
          if (refresh(last)) toast(picked.length + " model" + (picked.length === 1 ? "" : "s") + " added to " + p.id + offHint());
          else addSel.disabled = false;
        }, function (err) {
          addSel.disabled = false;
          toast("Could not add: " + (err && err.message ? err.message : String(err)), true);
        });
      });
      act.appendChild(addSel);
      var close = el("button", "cdbx-clear", "Close");
      close.type = "button";
      close.addEventListener("click", function () { box.remove(); });
      act.appendChild(close);
      box.appendChild(act);
      return box;
    }

    function field(form, label, control, note) {
      var row = el("div", "cdbx-row cdbx-models-field");
      var main = el("div", "cdbx-row-main");
      var name = main.appendChild(el("div", "cdbx-id", label));
      name.id = "cdbx-models-field-" + (++fieldCount);
      control.setAttribute("aria-labelledby", name.id);
      // Several controls under one name, e.g. the effort levels.
      if (!/^(INPUT|SELECT|TEXTAREA)$/.test(control.tagName)) control.setAttribute("role", "group");
      if (note) main.appendChild(el("div", "cdbx-note", note));
      row.appendChild(main);
      var aside = el("div", "cdbx-row-aside");
      aside.appendChild(control);
      row.appendChild(aside);
      form.appendChild(row);
      return control;
    }
    function input(type, value, placeholder) {
      var c = el("input", "cdbx-input");
      c.type = type;
      c.value = value || "";
      if (placeholder) c.placeholder = placeholder;
      c.autocomplete = "off";
      c.spellcheck = false;
      return c;
    }
    function checkbox(checked) {
      var c = el("input");
      c.type = "checkbox";
      c.checked = !!checked;
      return c;
    }

    // Add (existing === null) or edit a provider. The key field is write-only:
    // empty keeps whatever is stored.
    function providerForm(existing, st) {
      var form = el("div", "cdbx-models-form");
      var preset = null;
      if (!existing && st.presets && st.presets.length) {
        preset = el("select", "cdbx-select");
        var none = el("option", "", "pick a preset or fill in by hand");
        none.value = "";
        preset.appendChild(none);
        st.presets.forEach(function (pr) {
          var o = el("option", "", pr.label + " - " + pr.baseUrl);
          o.value = pr.id;
          preset.appendChild(o);
        });
        field(form, "Preset", preset, "Prefills the fields below; everything stays editable.");
      }
      var id = field(form, "Provider id", input("text", existing ? existing.id : "", "provider-id"),
        "Short name used in logs and the Settings state line. Letters, digits, - and _.");
      if (existing) id.disabled = true;
      var url = field(form, "Base URL", input("text", existing ? existing.baseUrl : "", "https://api.example.com/anthropic"),
        "The Anthropic-compatible endpoint; /v1/messages is appended.");
      var keyStored = !!(existing && existing.keyOk && existing.keySource !== "none");
      var key = field(form, "API key", input("password", "", keyStored ? "stored - type to replace"
          : existing && existing.noKey ? "none needed - type one only if the endpoint wants it" : "API key"),
        "Stored in this profile in a file only you can read, never shown again, sent only to that endpoint.");
      var noKey = field(form, "This endpoint needs no API key", checkbox(!!(existing && existing.noKey)),
        "On for a server that takes requests without a key (Ollama and other local servers): no key is sent and " +
        "none is asked for. A key typed above is still stored and sent.");
      var noKeyWarn = el("div", "cdbx-note cdbx-models-warn cdbx-models-nokey-remote", NO_KEY_REMOTE);
      form.appendChild(noKeyWarn);
      function syncNoKey() {
        noKeyWarn.style.display = noKey.checked && url.value.trim() && !loopbackUrl(url.value.trim()) ? "" : "none";
        if (!keyStored) key.placeholder = noKey.checked ? "none needed - type one only if the endpoint wants it" : (key.dataset.hint || "API key");
      }
      noKey.addEventListener("change", syncNoKey);
      url.addEventListener("input", syncNoKey);
      syncNoKey();
      var modelsUrl = field(form, "Models list URL", input("text", existing ? existing.modelsUrl || "" : "", "optional - found automatically"),
        "Where the provider lists its models (GET, OpenAI or Anthropic shape), on the base URL's host - the key " +
        "goes nowhere else. Left empty, fetch models tries the preset's address, then <base URL>/v1/models, " +
        "<origin>/v1/models and <origin>/models.");
      var userAgent = field(form, "User-Agent", input("text", existing ? existing.userAgent || "" : "", "optional - the runtime's own"),
        "Sent with every request to this endpoint: the sessions', and fetch models, test and detect here. Empty: " +
        "\"node\" (what the local forwarder and the app send by default), or on Anthropic's API the CLI's own. Printable ASCII, " +
        "300 characters at most.");
      var sessionHeader = field(form, "Session header", input("text", existing ? existing.sessionHeader || "" : "", "optional, e.g. x-opencode-session"),
        "Header carrying a stable per-conversation ID on every Messages request (and on test and detect here) for " +
        "routing and prompt caching - OpenCode Go requires x-opencode-session. Empty: none sent.");
      // Anthropic's API uses the billing line: not offered there.
      var stripBilling = existing && existing.native ? null
        : field(form, "Drop the billing line", checkbox(existing ? existing.stripBillingHeader : false),
          "Claude Code starts the system prompt with a line for Anthropic's billing (x-anthropic-billing-header: ... " +
          "cc_entrypoint=claude-desktop ...). On: it is left out of requests to this endpoint; the rest of the " +
          "prompt is unchanged. Ignored for Anthropic's API, which uses it.");
      // Effort: an API convention of the provider (DeepSeek: low/high/max),
      // so it is set here and every model of the provider inherits it. The
      // preset fills it when it knows; detect asks the provider (one minimal
      // request per level to its first model).
      var offered = existing && Array.isArray(existing.effort) ? existing.effort.slice() : EFFORT_LEVELS.slice();
      var levelsBox = el("div", "cdbx-models-levels");
      var levelBoxes = {};
      EFFORT_LEVELS.forEach(function (lv) {
        var lab = el("label", "cdbx-models-level");
        var cb = checkbox(offered.indexOf(lv) !== -1);
        lab.appendChild(cb);
        lab.appendChild(document.createTextNode(" " + lv));
        levelsBox.appendChild(lab);
        levelBoxes[lv] = cb;
      });
      var detect = el("button", "cdbx-clear", "Detect");
      detect.type = "button";
      detect.title = "Send one minimal request with each level to this provider's first model and tick the ones it accepts";
      detect.disabled = !(existing && existing.keyOk && existing.models.length);
      if (detect.disabled) detect.title = existing ? (existing.keyOk ? "Needs at least one model" : "Needs the key and at least one model") : "Save the provider and add a model first";
      detect.addEventListener("click", function () {
        detect.disabled = true;
        detect.textContent = "Detecting...";
        api.customModelsEffortProbe(existing.id, "").then(function (r) {
          detect.disabled = false;
          detect.textContent = "Detect";
          if (failed(r)) { toast("Could not detect: " + reason(r), true); return; }
          EFFORT_LEVELS.forEach(function (lv) { levelBoxes[lv].checked = r.accepted.indexOf(lv) !== -1; });
          var refused = Object.keys(r.rejected || {});
          toast(existing.id + " accepts " + r.accepted.join(", ") + (refused.length ? " - refused: " + refused.join(", ") : "") + " - Save to apply");
        }, function (err) {
          detect.disabled = false;
          detect.textContent = "Detect";
          toast("Could not detect: " + (err && err.message ? err.message : String(err)), true);
        });
      });
      levelsBox.appendChild(detect);
      field(form, "Effort levels", levelsBox,
        "The levels this provider's API distinguishes under the app's names - the same for all its models. " +
        "Only those appear in the picker's effort menu, sent as they are. A preset fills it in from the " +
        "provider's documentation; detect asks the provider, which tells strict APIs (a refused name is a " +
        "400) but not permissive ones that accept every name and fold the extra ones (DeepSeek does). A level " +
        "still refused at run time is dropped from that request and logged.");
      var chosenPreset = existing ? existing.preset || "" : "";
      if (preset) {
        preset.addEventListener("change", function () {
          var pr = null;
          st.presets.forEach(function (x) { if (x.id === preset.value) pr = x; });
          chosenPreset = pr ? pr.id : "";
          if (!pr) return;
          id.value = pr.id;
          url.value = pr.baseUrl;
          key.dataset.hint = pr.keyHint || "API key";
          noKey.checked = pr.noKey === true;
          syncNoKey();
          modelsUrl.value = pr.modelsUrl || "";
          userAgent.value = pr.userAgent || "";
          sessionHeader.value = pr.sessionHeader || "";
          if (stripBilling) stripBilling.checked = pr.stripBillingHeader === true;
          var lv = pr.effort || EFFORT_LEVELS;
          EFFORT_LEVELS.forEach(function (l) { levelBoxes[l].checked = lv.indexOf(l) !== -1; });
        });
      }
      var actions = el("div", "cdbx-models-actions");
      var save = el("button", "cdbx-btn", existing ? "Save" : "Add provider");
      save.type = "button";
      save.addEventListener("click", function () {
        save.disabled = true;
        var payload = { id: id.value, baseUrl: url.value, apiKey: key.value, noKey: noKey.checked === true, preset: chosenPreset, modelsUrl: modelsUrl.value,
          userAgent: userAgent.value, sessionHeader: sessionHeader.value,
          effort: EFFORT_LEVELS.filter(function (lv) { return levelBoxes[lv].checked; }) };
        if (stripBilling) payload.stripBillingHeader = stripBilling.checked;
        api.customModelsProviderSet(payload).then(function (r) {
          if (failed(r)) { save.disabled = false; toast("Could not save: " + reason(r), true); return; }
          refresh(r);
          if (r.noKeyCleared) toast("Provider " + (existing ? existing.id : payload.id.trim()) + ": its base URL moved to another host, so \"needs no API key\" was cleared", true);
          var gone = [r.keyCleared && "the stored key", r.headersCleared && "the custom headers", r.extraBodyCleared && "the extra body fields"].filter(Boolean);
          if (gone.length) {
            toast("Provider " + (existing ? existing.id : payload.id.trim()) + " saved - its base URL moved to another host, so " +
              gone.join(" and ") + (gone.length === 1 && r.keyCleared ? " was" : " were") +
              " cleared" + (r.keyCleared ? ": paste the key again" : " (add them again in the config file)"), true);
          }
          else toast(existing ? "Provider " + existing.id + " saved"
            : "Provider " + payload.id.trim() + " added - fetch models on its card, or add one by hand");
        }, function (err) {
          save.disabled = false;
          toast("Could not save: " + (err && err.message ? err.message : String(err)), true);
        });
      });
      actions.appendChild(save);
      var cancel = el("button", "cdbx-clear", "Cancel");
      cancel.type = "button";
      cancel.addEventListener("click", function () { form.remove(); });
      actions.appendChild(cancel);
      form.appendChild(actions);
      return form;
    }

    // Add (existing === null) or edit a model of provider p.
    function modelForm(p, existing) {
      var form = el("div", "cdbx-models-form");
      var id = field(form, "Model id", input("text", existing ? existing.id : "", "model-id"),
        "The provider's own id. The app and the CLI see it as claude-<id>.");
      if (existing) id.disabled = true;
      var name = field(form, "Display name", input("text", existing ? (existing.name !== existing.id ? existing.name : "") : "", "Display name"),
        "What the picker shows.");
      var desc = field(form, "Description", input("text", existing ? existing.description : "", "optional subtitle"),
        "Optional line under the name. Anthropic's own entries have none.");
      var thinking = field(form, "Thinking", checkbox(existing ? existing.thinking : true),
        "Off: no effort menu, thinking never requested.");
      // The provider's levels; the default is chosen among them.
      var avail = Array.isArray(p.effort) && p.effort.length ? p.effort : EFFORT_LEVELS;
      var effort = el("select", "cdbx-select");
      avail.forEach(function (lv) {
        var o = el("option", "", lv);
        o.value = lv;
        effort.appendChild(o);
      });
      var want = existing && existing.effortDefault ? existing.effortDefault : "xhigh";
      if (avail.indexOf(want) === -1) want = avail.indexOf("xhigh") !== -1 ? "xhigh" : avail[avail.length - 1];
      effort.value = want;
      field(form, "Default effort", effort, "The level marked as the default in the picker's effort menu, among the provider's " +
        "levels (" + avail.join(", ") + "). It applies when the model is picked and the session's current level is not one " +
        "this model offers; a level it does offer is kept across the switch, the way the app does for its own models.");
      var vision = field(form, "Images", checkbox(existing ? existing.vision : true),
        "Off: images are replaced by a placeholder line before the request leaves.");
      // A preset may say which ids take images: a new model's box follows the
      // id until it is ticked by hand.
      var seeing = null;
      try { seeing = !existing && p.visionOnly ? new RegExp(p.visionOnly) : null; } catch (e) {}
      if (seeing) {
        vision.addEventListener("change", function () { seeing = null; });
        id.addEventListener("input", function () { if (seeing) vision.checked = !id.value.trim() || seeing.test(id.value.trim()); });
      }
      var webSearch = field(form, "Web search tool", checkbox(existing ? existing.webSearch !== false : true),
        "Whether the provider's API runs Anthropic's server-side web_search tool for this model (DeepSeek's " +
        "/anthropic API does). Off: that tool is stripped from its requests and the model is not offered as the " +
        "web-search model above. The model can still search through Claude Code's own WebSearch tool - that " +
        "search then runs where the Web search setting says, Anthropic by default.");
      // The window Claude Code works with (context gauge, auto-compaction):
      // 1M through the [1m] id, else the size declared for the session.
      var inheritedContext = CONTEXT_LABELS.some(function (c) { return c[0] === p.context; }) ? p.context : "1m";
      var context = el("select", "cdbx-select");
      CONTEXT_LABELS.forEach(function (c) {
        var o = el("option", "", c[1]);
        o.value = c[0];
        context.appendChild(o);
      });
      context.value = existing && existing.context ? existing.context : inheritedContext;
      field(form, "Context window", context,
        "The window Claude Code works with for this model: it sets the context gauge and when the session " +
        "auto-compacts. Pick the model's real window or less - past it the provider refuses the request instead " +
        "of the session compacting. \"both\" is for a provider that prices the two windows differently. The " +
        "provider receives the bare id either way." +
        (presetContext(p, lastState) ? " Preset default: " + inheritedContext + "." : " Default here: " + inheritedContext + "."));
      // Shown when it applies: this model listed under its bare id.
      var sharedNote = el("div", "cdbx-note cdbx-models-shared-context", SHARED_CONTEXT_NOTE +
        (lastState && lastState.sharedContext ? " Now: " + Math.round(lastState.sharedContext / 1000) + "k." : ""));
      form.appendChild(sharedNote);
      function syncShared() { sharedNote.style.display = context.value === "1m" ? "none" : ""; }
      context.addEventListener("change", syncShared);
      syncShared();
      var badge = field(form, "Badge", input("text", existing ? existing.badge : "", "optional, e.g. beta"),
        "Optional neutral badge next to the name.");
      // The sub-agent type: handed to the CLI with every new session, so
      // Claude launches this model by name. The texts default to generated
      // ones; the description is what Claude reads to decide when to use it.
      var defaults = existing && existing.agentDefaults ? existing.agentDefaults : { name: "", description: "", prompt: "" };
      var agent = field(form, "Sub-agent type", checkbox(existing ? existing.agent !== false : true),
        "Expose the model as a sub-agent type Claude can launch by name (Agent tool subagent_type, workflow agentType). " +
        "Read when a session opens.");
      var agentName = field(form, "Sub-agent name", input("text", existing ? existing.agentName && existing.agentName !== defaults.name ? existing.agentName : "" : "", defaults.name || "generated from the display name"),
        "Lowercase letters, digits and - (40 max). Empty: generated from the display name.");
      var agentDesc = field(form, "Sub-agent description", input("text", existing ? existing.agentDescription : "", "generated"),
        "What Claude reads to decide when to launch it - a role and its limits, in your words. Empty: a generic line." +
        (defaults.description ? " Generated: \"" + defaults.description + "\"" : ""));
      var agentPrompt = el("textarea", "cdbx-area cdbx-models-agent-prompt");
      agentPrompt.value = existing ? existing.agentPrompt || "" : "";
      agentPrompt.placeholder = "generated";
      agentPrompt.spellcheck = false;
      field(form, "Sub-agent prompt", agentPrompt,
        "Its system prompt. Empty: a generic one." + (defaults.prompt ? " Generated: \"" + defaults.prompt + "\"" : ""));
      var actions = el("div", "cdbx-models-actions");
      var save = el("button", "cdbx-btn", existing ? "Save" : "Add model");
      save.type = "button";
      save.addEventListener("click", function () {
        save.disabled = true;
        var payload = { id: id.value, name: name.value, description: desc.value, badge: badge.value,
          thinking: thinking.checked, vision: vision.checked, webSearch: webSearch.checked,
          context: context.value, effortDefault: effort.value,
          agent: agent.checked, agentName: agentName.value, agentDescription: agentDesc.value, agentPrompt: agentPrompt.value };
        call("customModelsModelSet", p.id, payload).then(function (okd) {
          if (!okd) save.disabled = false;
          else toast(existing ? "Model " + existing.id + " saved" : "Model " + payload.id.trim() + " added to " + p.id + offHint());
        });
      });
      actions.appendChild(save);
      var cancel = el("button", "cdbx-clear", "Cancel");
      cancel.type = "button";
      cancel.addEventListener("click", function () { form.remove(); });
      actions.appendChild(cancel);
      form.appendChild(actions);
      return form;
    }

    draw(state);
  }

  // --- Anthropic flag state, shared ----------------------------------------
  // What the Anthropic page and the Computer Use page's two flag rows
  // (Code sessions, drawn cursor) read: the maps of one cdb-flags:read answer, and the two questions
  // asked of them. One definition, so the pages cannot disagree.
  function gbFlagMaps(state) {
    return {
      server: state.server || {},
      effective: state.effective || {},
      overrides: state.overridesJson || {},
      jsoncIds: state.overridesJsonc || {},
      builtins: state.builtins || {}
    };
  }

  // The value the switch shows: the one SAVED to apply, so a click always
  // writes its opposite. A .jsonc override wins, then a .json override, then our
  // built-in forces, then what the account serves. Not the running store: it
  // still carries an override that was cleared since the last flag load.
  function gbFlagIsOn(m, id) {
    var has = Object.prototype.hasOwnProperty;
    if (has.call(m.jsoncIds, id)) return m.jsoncIds[id] === true;
    if (has.call(m.overrides, id)) return m.overrides[id] === true;
    if (has.call(m.builtins, id)) return m.builtins[id] === true;
    var entry = m.server[id];
    return !!entry && entry.on === true;
  }

  // What the running app reports for the flag right now, or null when the
  // feature store has not loaded (unknown).
  function gbFlagRunning(m, id) {
    var entry = m.effective[id] || m.server[id];
    return entry ? entry.on === true : null;
  }

  function gbFlagOrigin(m, id) {
    var has = Object.prototype.hasOwnProperty;
    var saved = has.call(m.jsoncIds, id) || has.call(m.overrides, id);
    var running = gbFlagRunning(m, id);
    // A saved override the running app has not picked up yet says so.
    var tail = saved && running !== null && running !== gbFlagIsOn(m, id)
      ? ", applies after a restart (" + (running ? "on" : "off") + " right now)" : "";
    if (has.call(m.jsoncIds, id)) return "set in claude-desktop-extra.jsonc" + tail;
    if (has.call(m.overrides, id)) return "your override (" + JSON.stringify(m.overrides[id]) + ")" + tail;
    if (has.call(m.builtins, id)) return "forced on by claude-desktop-extra for Linux";
    var entry = m.server[id];
    if (entry) return entry.on === true ? "on for your account" : "off for your account";
    return "not in your account's flag payload";
  }

  // --- Computer Use: the drawn cursor in the glow (Anthropic flag) ----------
  // Not one of our switches: Anthropic's GrowthBook flag 1916550538, shown here
  // because it changes what Computer Use looks like. It goes through the very
  // channels the Anthropic page uses (flagsRead / flagsSet /
  // flagsUnset, the one growthbookOverrides writer in the main half) and reads
  // the state through the same gbFlag* helpers, so an override made on either
  // page shows on the other the next time that page is drawn. Offered states:
  // follow Anthropic (no override, the default), forced on, forced off - the
  // switch writes on/off, "clear" removes the override.
  var CU_DRAWN_CURSOR_FLAG = "1916550538";

  // --- Computer Use in Code sessions (two Anthropic flags, one switch) ------
  // Where Anthropic's rollout has Computer Use on for chats only, upstream
  // refuses a local Code session's calls unless both flags below are on. Off
  // (the default) writes nothing and follows Anthropic; on forces both flags
  // through the same channels and helpers as the drawn-cursor row, so this row
  // and the Anthropic page show the same state. Off removes the overrides, it
  // never forces a flag off. A flag the .jsonc sets is never written here.
  var CU_CODE_FLAGS = ["2461748452", "3676943315"];

  // Everything the row shows and may write, from one flags read.
  function cuCodeState(maps, storeSeen) {
    var has = Object.prototype.hasOwnProperty;
    var flags = CU_CODE_FLAGS.map(function (id) {
      var locked = has.call(maps.jsoncIds, id);
      var mine = !locked && has.call(maps.overrides, id);
      var on = gbFlagIsOn(maps, id);
      var where = locked ? "set to " + JSON.stringify(maps.jsoncIds[id]) + " in claude-desktop-extra.jsonc"
        : mine ? "your override (" + JSON.stringify(maps.overrides[id]) + ")"
        : !storeSeen ? "not loaded yet"
        : on ? "on for your account" : "off for your account";
      return { id: id, locked: locked, mine: mine, on: on, where: where, running: gbFlagRunning(maps, id) };
    });
    function every(k) { return flags.every(function (f) { return f[k]; }); }
    function some(k) { return flags.some(function (f) { return f[k]; }); }
    var on = every("on");
    var lockedOff = flags.some(function (f) { return f.locked && !f.on; });
    var forcedOff = flags.some(function (f) { return (f.locked || f.mine) && !f.on; });
    var partly = !on && !forcedOff && flags.some(function (f) { return (f.locked || f.mine) && f.on; });
    var list = flags.map(function (f) { return f.id + " " + f.where; }).join(", ");
    var line;
    if (on && every("locked")) line = "on - locked, both flags are set in claude-desktop-extra.jsonc";
    else if (on && every("mine")) line = "on - your override forces both flags on";
    else if (on && !some("locked") && !some("mine")) line = "on - Anthropic has both flags on for your account";
    else if (on) line = "on - " + list;
    else if (lockedOff) line = "off - locked: " + list;
    else if (forcedOff) line = "off - forced off: " + list;
    else if (partly) line = "partly on, Code sessions need both flags: " + list;
    else line = "off - Code sessions follow Anthropic's rollout for your account (" + list + ")";
    // What the running app has, when that differs from what is saved.
    var known = flags.every(function (f) { return f.running !== null; });
    var pending = known && every("running") !== on;
    if (pending) line += ". Not applied yet, still " + (on ? "off" : "on") + " right now";
    var short = pending ? "" : every("locked") ? "set in your overrides file"
      : on && some("mine") ? "your override" : on ? "on for your account"
      : lockedOff ? "locked off" : forcedOff ? "forced off" : partly ? "partly on, needs both flags" : "follows Anthropic";
    return {
      on: on,
      short: short,
      line: line,
      pending: pending,
      runningKnown: known,
      // Off can only remove overrides made here or on the Anthropic page.
      canToggle: on ? some("mine") : !lockedOff,
      canClear: !on && some("mine"),
      anyLocked: some("locked"),
      toSet: flags.filter(function (f) { return !f.locked && !(f.mine && f.on); }).map(function (f) { return f.id; }),
      toUnset: flags.filter(function (f) { return f.mine; }).map(function (f) { return f.id; })
    };
  }

  function renderCuCodeSessionsRow(host) {
    if (!api || typeof api.flagsRead !== "function" || typeof api.flagsSet !== "function" ||
        typeof api.flagsUnset !== "function") return;
    var TITLE = "Computer Use in Code sessions";
    var details = [
      "Without it such a session is refused with \"Computer use is not available here right now. The user's " +
        "organization may have turned it off ...\".",
      "On, a Code session can see the screen and control the apps you approve - or every app, while Ask before " +
        "Computer Use controls an app is off.",
      "On forces two Anthropic flags: " + CU_CODE_FLAGS[0] + " (Computer Use in the Code tab) and " + CU_CODE_FLAGS[1] +
        " (Computer Use on Linux). Off follows Anthropic. Your organization's Computer use setting, the managed " +
        "computerUseEnabled setting and your approval still apply.",
      "It is saved at once. Claude reads its flags when it starts, about once an hour and when the account changes; " +
        "then it also applies to sessions that are already open."
    ];
    var row = host.row({
      title: TITLE, tags: ["Restart"], state: "Loading...",
      sentence: "Lets Code sessions use the computer where Anthropic allows it only in chats.",
      caution: "While Ask is off, a session can control every app.",
      details: details,
      keywords: CU_CODE_FLAGS.join(" ") + " not available here right now organization turned off rollout"
    });
    row.node.setAttribute("data-cdbx-cu-code", "1");
    var clearBtn = row.control(button("Clear", "cdbx-clear"));
    clearBtn.hidden = true;
    clearBtn.title = "Remove your overrides of these flags and follow Anthropic again";
    var toggle = row.control(el("button", "cdbx-switch"));
    toggle.type = "button";
    toggle.setAttribute("role", "switch");
    toggle.setAttribute("aria-checked", "false");
    toggle.setAttribute("aria-label", "let Code sessions use Computer Use");
    toggle.disabled = true;

    var maps = null;
    var storeSeen = false;
    var st = null;
    var changed = false;

    function take(state) {
      maps = gbFlagMaps(state);
      storeSeen = state.storeSeen === true;
    }
    function sync() {
      st = cuCodeState(maps, storeSeen);
      var owed = st.pending || (changed && !st.runningKnown);
      var word = st.on ? "On" : "Off";
      toggle.setAttribute("aria-checked", st.on ? "true" : "false");
      setBusy(toggle, false);
      toggle.disabled = !st.canToggle;
      toggle.title = st.canToggle ? ""
        : st.anyLocked ? "Edit claude-desktop-extra.jsonc to change this"
        : "Anthropic has this on for your account. To force a flag off, use the Anthropic page.";
      clearBtn.disabled = false;
      clearBtn.hidden = !st.canClear;
      row.setState(owed ? word + " after a restart" : st.short ? word + " - " + st.short : word, owed);
      row.setDetails(details.concat(["Now: " + st.line]));
      row.lock(st.anyLocked);
      CU_CODE_FLAGS.forEach(function (id) { oweRestart(flagLabel(id), owed); });
    }

    // One flag after the other. A failed write ends in a fresh read, so the row
    // shows what is really saved, and the toast names what is not.
    function write(ids, value) {
      var errors = [];
      setBusy(toggle, true);
      clearBtn.disabled = true;
      return ids.reduce(function (before, id) {
        return before.then(function () {
          // Switching on stops at the first failure; switching off goes on, so
          // as many overrides as possible are removed.
          if (errors.length && value) return;
          return Promise.resolve().then(function () {
            return value ? api.flagsSet(id, true) : api.flagsUnset(id);
          }).then(function (res) {
            if (failed(res)) { errors.push(id + ": " + reason(res)); return; }
            changed = true;
            if (value) maps.overrides[id] = true;
            else delete maps.overrides[id];
          }, function (err) { errors.push(id + ": " + errText(err)); });
        });
      }, Promise.resolve()).then(function () {
        if (!errors.length) return;
        return Promise.resolve().then(function () { return api.flagsRead(); })
          .then(function (state) { if (!failed(state)) take(state); }, function () {});
      }).then(function () {
        sync();
        if (errors.length) {
          toast("Could not " + (value ? "switch on" : "switch off") + " completely - " + errors.join("; "), true);
          return;
        }
        row.flash();
        toast(value ? "Computer Use in Code sessions is on - saved, restart to apply it now"
          : st.on ? "Your overrides are removed - Anthropic has both flags on for your account"
          : st.anyLocked ? "Your override is removed - claude-desktop-extra.jsonc still sets a flag"
          : "Code sessions follow Anthropic again - saved, restart to apply it now");
      });
    }

    Promise.all([
      typeof api.flagsCatalog === "function" ? api.flagsCatalog() : Promise.resolve(null),
      api.flagsRead()
    ]).then(function (both) {
      var catalog = both[0];
      var state = both[1];
      // A build that no longer knows one of the flags cannot be switched on.
      if (catalog && !failed(catalog) && Array.isArray(catalog.entries) &&
          !CU_CODE_FLAGS.every(function (id) { return catalog.entries.some(function (e) { return e && e.id === id; }); })) {
        row.show(false);
        return;
      }
      if (failed(state) && /Linux only/.test(reason(state))) { row.show(false); return; }
      if (failed(state)) { row.setState("Unavailable: " + reason(state)); return; }
      take(state);
      sync();
      toggle.addEventListener("click", function () {
        if (toggle.disabled || isBusy(toggle)) return;
        if (st.on) write(st.toUnset, false);
        else write(st.toSet, true);
      });
      clearBtn.addEventListener("click", function () { if (!clearBtn.disabled) write(st.toUnset, false); });
    }, function (err) {
      row.setState("Unavailable: " + errText(err));
    });
    return row;
  }

  // --- Computer Use: show the glow ----------------------------------------
  // On by default (main answers enabled unless the key is false). Main side:
  // cdb-cu-glow:* in js/extra_settings_main.js; js/cu_linux_executor.js (and
  // js/executor_linux.js on KDE Plasma Wayland) reads it at every Computer Use
  // start (their __cdbCuGlowOff), so a flip applies
  // from the next one. It tells the drawn-cursor row below whether the glow
  // is on (ctx.setGlow).
  function cusGlowLine(st) {
    var s = st && st.screenshots;
    if (!s || typeof s !== "object") return "";
    var sess = typeof s.session === "string" && s.session ? s.session : "this session";
    // kwin mode: "overlay" when its bridge hands the glow to the shared
    // overlay, "kwin" when it draws its own (an older kwin-portal-bridge).
    if (s.glow === "kwin" || (s.kwin === true && !s.glow)) {
      return "On this session (" + sess + ") the KDE bridge draws its own glow while it shares the screen; this switch does not turn that one off (a kwin-portal-bridge with the glow overlay hands it over).";
    }
    if (s.glow === "x11") return "On this session (" + sess + ") Anthropic's own glow is shown (it needs a compositing manager).";
    if (s.glow === "overlay") return "On this session (" + sess + ") the bundled bridge draws the glow.";
    if (s.glow === "none") return "On this session (" + sess + ") no glow is shown: the bridge for this desktop does not draw it.";
    return "";
  }
  function renderCuGlowRow(host, panel, ctx) {
    var sess = el("p");
    sess.setAttribute("data-cdbx-glow-session", "1");
    sess.hidden = true;
    var row = host.toggle({
      title: "Show the glow while Claude uses the computer",
      sentence: "Shows a thin orange rim at the edge of the screen while Claude is using it.",
      details: [
        "Off means you get no visible sign on the screen that Claude is working; Computer Use itself works the same. " +
          "The drawn cursor below needs the glow.",
        "X11 with a compositing manager shows Anthropic's glow. sway, Hyprland, niri, Umbriel, other compositors " +
          "served by wlroots-bridge, KDE Plasma and GNOME (Wayland) show it when the bundled bridge can draw it. A " +
          "KDE bridge without the glow overlay keeps drawing its own glow.",
        "It applies from the next Computer Use task.",
        sess
      ],
      keywords: "orange glow rim border overlay indicator",
      ariaLabel: "show the glow while Claude uses the computer",
      read: "cuGlowRead",
      write: "cuGlowSet",
      // The downstream Windows build carries this page; its main side answers
      // "Linux only" and the row must not appear there.
      hideIf: function (res) { return failed(res) && /Linux only/.test(reason(res)); },
      isOn: function (res) {
        var on = res.enabled !== false;
        if (ctx && typeof ctx.setGlow === "function") ctx.setGlow(on);
        return on;
      },
      writeArg: function (next) { return next; },
      toast: function (next) {
        if (ctx && typeof ctx.setGlow === "function") ctx.setGlow(next);
        return next
          ? "The glow shows again from the next Computer Use task"
          : "No glow from the next Computer Use task";
      },
      errorPrefix: "Could not change the setting: "
    });
    if (!row || !ctx || typeof ctx.watch !== "function") return row;
    ctx.watch(function (st) {
      var t = cusGlowLine(st);
      sess.textContent = t;
      sess.hidden = !t;
    });
    return row;
  }

  function renderCuDrawnCursorRow(host, panel, ctx) {
    if (!api || typeof api.flagsRead !== "function" || typeof api.flagsSet !== "function" ||
        typeof api.flagsUnset !== "function") return;
    var id = CU_DRAWN_CURSOR_FLAG;
    var TITLE = "Drawn cursor in the glow";
    var sessionNote = el("p");
    sessionNote.setAttribute("data-cdbx-flag-session", "1");
    sessionNote.hidden = true;
    var details = [
      "This is Anthropic's flag " + id + ", not a switch of this package. Without a change here it follows " +
        "Anthropic's setting for your account; Clear removes your change.",
      "The arrow jumps at once when nobody is at the computer (no input for 5 minutes, or the screen is locked).",
      "You see it wherever the glow is shown. There is none on a background display, on X11 without a compositing " +
        "manager, or with the glow off.",
      sessionNote
    ];
    var row = host.row({
      title: TITLE, tags: ["Anthropic flag", "Restart"], state: "Loading...",
      sentence: "Shows an arrow that moves to each spot before Claude clicks, about half a second per click.",
      details: details,
      keywords: id + " pointer arrow cursor animation glide growthbook flag"
    });
    row.node.setAttribute("data-cdbx-flag", id);
    var clearBtn = row.control(button("Clear", "cdbx-clear"));
    clearBtn.hidden = true;
    clearBtn.title = "Remove this override and follow Anthropic again";
    var toggle = row.control(el("button", "cdbx-switch"));
    toggle.type = "button";
    toggle.setAttribute("role", "switch");
    toggle.setAttribute("aria-checked", "false");
    toggle.setAttribute("aria-label", "Anthropic flag " + id + ": drawn cursor in the glow");
    toggle.disabled = true;

    // Why this session shows no drawn cursor, if it does not: the glow switch
    // above is off, or the status block's session facts (what draws the glow
    // here; nothing new is detected on this page).
    var lastSt = null;
    function sessionWhy() {
      if (ctx && ctx.glowOn === false) {
        return ["No drawn cursor: the glow is off.",
          "The drawn cursor needs the glow, which is off (Show the glow while Claude uses the computer, above)."];
      }
      var s = lastSt && lastSt.screenshots;
      if (!s || typeof s !== "object") return null;
      var sess = typeof s.session === "string" && s.session ? s.session : "this session";
      if (s.glow === "kwin" || (s.kwin === true && !s.glow)) {
        return ["No drawn cursor here: KDE draws its own glow.",
          "This session (" + sess + ") shows no drawn cursor: the KDE bridge draws its own glow, without one."];
      }
      if (s.glow === "none") {
        return ["No drawn cursor here: no glow is drawn.",
          "This session (" + sess + ") shows no drawn cursor: no glow is drawn here."];
      }
      return null;
    }
    function syncSessionNote() {
      var t = sessionWhy();
      sessionNote.textContent = t ? t[1] : "";
      sessionNote.hidden = !t;
      row.setCaution(t ? t[0] : "");
    }
    if (ctx && typeof ctx.watch === "function") ctx.watch(function (st) { lastSt = st; syncSessionNote(); });
    if (ctx && typeof ctx.onGlow === "function") ctx.onGlow(syncSessionNote);

    function fail(prefix, err) { toast(prefix + errText(err), true); }

    Promise.all([
      typeof api.flagsCatalog === "function" ? api.flagsCatalog() : Promise.resolve(null),
      api.flagsRead()
    ]).then(function (both) {
      var catalog = both[0];
      var state = both[1];
      // A build that no longer knows this flag has nothing to show.
      if (catalog && !failed(catalog) && Array.isArray(catalog.entries) &&
          !catalog.entries.some(function (e) { return e && e.id === id; })) {
        row.show(false);
        return;
      }
      // The downstream Windows build carries this page; its main side says so.
      if (failed(state) && /Linux only/.test(reason(state))) { row.show(false); return; }
      if (failed(state)) { row.setState("Unavailable: " + reason(state)); return; }

      var maps = gbFlagMaps(state);
      var has = function () { return Object.prototype.hasOwnProperty.call(maps.overrides, id); };
      var locked = Object.prototype.hasOwnProperty.call(maps.jsoncIds, id);
      // What the running app had when the page was drawn: what a restart is
      // owed against.
      var started = gbFlagRunning(maps, id), changed = false;
      function sync() {
        var on = gbFlagIsOn(maps, id);
        var word = on ? "On" : "Off";
        var origin = gbFlagOrigin(maps, id);
        var owed = started === null ? changed : started !== on;
        toggle.setAttribute("aria-checked", on ? "true" : "false");
        row.setState(owed ? word + " after a restart"
          : locked ? word
          : /^(on|off) for your account$/.test(origin) ? word + " for your account" : word + " - " + origin, owed);
        clearBtn.hidden = !has() || locked;
        row.setDetails(details.concat(["Now: " + origin]));
        row.lock(locked);
        oweRestart(flagLabel(id), owed);
      }
      clearBtn.addEventListener("click", function () {
        api.flagsUnset(id).then(function (res) {
          if (failed(res)) { toast("Could not clear " + id + ": " + reason(res), true); return; }
          delete maps.overrides[id];
          delete maps.effective[id];
          changed = true;
          sync();
          row.flash();
          toast("Cleared the override for " + id + " - restart to pick it up");
        }, function (err) { fail("Could not clear " + id + ": ", err); });
      });
      sync();
      if (locked) {
        toggle.title = "Edit claude-desktop-extra.jsonc to change this flag";
        return;
      }
      toggle.disabled = false;
      toggle.addEventListener("click", function () {
        if (isBusy(toggle)) return;
        var next = toggle.getAttribute("aria-checked") !== "true";
        setBusy(toggle, true);
        api.flagsSet(id, next).then(function (res) {
          setBusy(toggle, false);
          if (failed(res)) { toast("Could not save " + id + ": " + reason(res), true); return; }
          maps.overrides[id] = next;
          changed = true;
          sync();
          row.flash();
          toast(id + " set to " + next + " - saved, restart to pick it up");
        }, function (err) { setBusy(toggle, false); fail("Could not save " + id + ": ", err); });
      });
    }, function (err) {
      row.setState("Unavailable: " + errText(err));
    });
    return row;
  }

  // --- anthropic features panel --------------------------------------------
  // Anthropic's own GrowthBook flags. Nothing here applies live: the app reads
  // most of them once at startup, so this panel carries the restart notice the
  // Community panel does not need.

  // --- long catalogues ------------------------------------------------------
  // The Anthropic page's flags and the Deployment page's keys: closed sections
  // that draw their rows when opened or searched, a chunk at a time.
  var CAT_OPEN = 60, CAT_FIND = 25;
  function hasAll(text, words) {
    return words.every(function (w) { return text.indexOf(w) >= 0; });
  }
  // o: { all: every entry, shown(): those listed without a search, hay(entry):
  // plain() text the search reads, draw(entry) -> loose row, listed(entry): it
  // has a row in the section above, where a search finds it, version(): changes
  // when shown() does }
  function catalogSection(page, sec, o) {
    var list = [], at = 0, words = [], drawn = null;
    var more = button("Show more", "cdbx-btn", function () {
      fill();
      page.sync();
      if (more.isConnected) more.focus();
    });
    function fill() {
      var end = Math.min(list.length, at + (words.length ? CAT_FIND : CAT_OPEN));
      more.remove();
      for (; at < end; at++) {
        var row = o.draw(list[at]);
        if (words.length && row.fold && !hasAll(plain(row.words()), words)) row.fold.open = true;
      }
      if (at < list.length) {
        more.textContent = "Show more (" + (list.length - at) + " left)";
        sec.body.appendChild(more);
      }
    }
    sec.node.addEventListener("toggle", function () { if (sec.node.open && !at) fill(); });
    sec.match = function (w) {
      var found = w.length ? o.all.filter(function (e) { return !o.listed(e) && hasAll(o.hay(e), w); }) : o.shown();
      var key = w.join(" ") + "\n" + (o.version ? o.version() : "");
      sec.total = w.length ? o.all.length : found.length;
      sec.show(!!sec.total);
      // Also when something it had not drawn matches now: a cleared override comes
      // back from the section above. One that went there keeps its row until the next
      // search, so the list does not move under the pointer.
      var fresh = key !== drawn || (w.length > 0 && found.some(function (e) { return list.indexOf(e) < 0; }));
      if (fresh) {
        drawn = key;
        words = w;
        list = found;
        at = 0;
      }
      var draw = !at && (w.length ? found.length : sec.isOpen());
      if (!fresh && !draw) return found.length;
      // Built out of the page: a keystroke replaces many rows at once, and each
      // change to a list that is on show costs a style pass.
      var next = sec.body.nextSibling;
      sec.node.removeChild(sec.body);
      if (fresh) sec.body.textContent = "";
      if (draw) fill();
      sec.node.insertBefore(sec.body, next);
      return found.length;
    };
  }

  // One sentence out of a catalogue note: its first clause, 24 words at most.
  function noteSentence(note) {
    var text = String(note || "").replace(/\s*\(new (?:in|since) v[\d.]+\)/g, "").replace(/^\(value flag[^)]*\)\s*/, "").trim();
    var parts = text.split(/(;\s+|\.\s+(?=[A-Z(])|\s+-\s+)/), first = parts[0];
    // Too short to say anything ("Code: Q$"): take the next clause with it.
    for (var i = 1; i < parts.length && first.split(/\s+/).length < 4; i += 2) first += parts[i] + parts[i + 1];
    first = first.replace(/[.;:,]+$/, "");
    // A cut inside brackets: end before them.
    for (var open = first.lastIndexOf("("); open > 0 && first.split("(").length > first.split(")").length; open = first.lastIndexOf("(", open - 1)) {
      first = first.slice(0, open).trim();
    }
    var w = first.split(/\s+/);
    if (w.length > 24) return w.slice(0, 24).join(" ") + "...";
    return first ? first + "." : "";
  }

  // --- anthropic flags panel -------------------------------------------------
  var QW_FLAG_ID = "3834698282";
  var flagBase = {};       // id -> what the running app had before a change here

  // The other page that shows this flag as a row of its own.
  function flagTag(id) {
    if (CU_CODE_FLAGS.indexOf(id) >= 0 || id === CU_DRAWN_CURSOR_FLAG) return "Computer Use";
    return id === QW_FLAG_ID ? "Quick write" : "";
  }
  // The label of the reset registry (__cdbEx_resetFlagEntries): the restart
  // notice is keyed by it.
  function flagLabel(id) {
    var row = CU_CODE_FLAGS.indexOf(id) >= 0 ? "Computer Use in Code sessions"
      : id === CU_DRAWN_CURSOR_FLAG ? "Drawn cursor in the glow"
      : id === QW_FLAG_ID ? "Quick write: Anthropic's own Wayland version" : "";
    return row ? row + " (flag " + id + ")" : "Flag " + id;
  }

  function renderFlags(panel, target) {
    // A link to one flag is a search for its id.
    if (target && target.rowTitle) target = { filter: target.rowTitle };
    var page = framePage(panel, {
      kind: "flags", target: target,
      lead: "Anthropic's hidden feature switches; change one only if you know what it does.",
      about: [
        "These are Anthropic's own GrowthBook flags, as this build reads them. Anthropic decides which ones are on for your account; a change here overrules that on this computer.",
        "Anthropic can rename, remove or repurpose a flag at any time.",
        "Most flags are read once at startup. Quitting Claude and opening it from your desktop launcher is the cleanest restart."
      ]
    });
    page.footer({});
    page.wait("Loading flags...");

    Promise.all([api.flagsCatalog(), api.flagsRead()]).then(function (both) {
      var catalog = both[0], state = both[1];
      if (failed(catalog)) { page.wait("The flag catalog is unavailable: " + reason(catalog), true); return; }
      if (failed(state)) { page.wait("Flag state is unavailable: " + reason(state), true); return; }
      page.wait(null);
      drawFlags(page, catalog, state);
    }, function (err) { page.wait("Flags are unavailable: " + errText(err), true); });
  }

  function drawFlags(page, catalog, state) {
    // The maps are shared by reference with the state helpers, so a write that
    // updates `overrides` here is what gbFlagIsOn() and gbFlagOrigin() read next.
    var maps = gbFlagMaps(state);
    var has = function (o, id) { return Object.prototype.hasOwnProperty.call(o, id); };
    var saved = function (id) { return has(maps.overrides, id) || has(maps.jsoncIds, id); };
    if (!state.storeSeen) {
      page.notice("store", { title: "The feature store has not loaded yet",
        text: "The switches show your saved overrides only until it has." });
    }

    // Built-in Linux forces that are not in the catalog still get a row - they
    // are flags this package changes for you.
    var entries = catalog.entries.slice(), known = {};
    entries.forEach(function (e) { known[e.id] = e; });
    Object.keys(maps.builtins).forEach(function (id) {
      if (!known[id]) entries.push(known[id] = { id: id, note: "forced on by claude-desktop-extra on Linux", valueFlag: false, warn: "" });
    });
    entries.forEach(function (e) { e.hay = plain(e.id + " " + (e.note || "")); });

    var painters = [], mine = {};
    var yours = page.section({ id: "overrides", title: "Your overrides" });
    var none = yours.body.appendChild(el("div", "cdbx-one", "None. Every flag follows your account."));

    function setOwed(id) {
      var running = gbFlagRunning(maps, id);
      if (!has(flagBase, id) && running === null) return;
      oweRestart(flagLabel(id), gbFlagIsOn(maps, id) !== (has(flagBase, id) ? flagBase[id] : running));
    }
    function remember(id) {
      if (has(flagBase, id)) return;
      var running = gbFlagRunning(maps, id);
      flagBase[id] = running === null ? gbFlagIsOn(maps, id) : running;
    }
    function changed(id) {
      painters = painters.filter(function (p) { return p.node.isConnected; });
      painters.forEach(function (p) { if (p.id === id) p.paint(); });
      setOwed(id);
      syncYours(id);
    }
    function syncYours(id) {
      var on = saved(id);
      if (on && !mine[id]) mine[id] = flagRow(known[id] || { id: id, gone: true }, yours.row);
      else if (mine[id]) mine[id].show(on);
      none.hidden = Object.keys(mine).some(function (k) { return saved(k); });
      page.touch();
    }

    // `make` turns the spec into a row: a registered one for the overrides, a
    // catalogue one else.
    function flagRow(entry, make) {
      var id = entry.id, tag = flagTag(id);
      var sentence = entry.gone ? "Not in this build's flag list. \"Reset this page\" removes it." : noteSentence(entry.note);
      var note = String(entry.note || "");
      var row = make({
        title: id, code: true, tags: tag ? [tag] : [], sentence: sentence,
        caution: entry.warn ? "DO NOT ENABLE - locked by claude-desktop-extra." : "",
        details: note && note !== sentence && note + "." !== sentence ? [note] : null
      });

      var toggle = null, clearBtn = null, chip = null;
      var locked = has(maps.jsoncIds, id);
      function write(call, done, problem) {
        remember(id);
        call.then(function (res) {
          if (toggle) setBusy(toggle, false);
          if (failed(res)) { toast(problem + reason(res), true); return; }
          done();
          changed(id);
          row.flash();
        }, function (err) {
          if (toggle) setBusy(toggle, false);
          toast(problem + errText(err), true);
        });
      }
      function paint() {
        var origin = gbFlagOrigin(maps, id);
        if (entry.valueFlag) origin += " - value flag, read-only here";
        else if (entry.warn) origin += " - locked by claude-desktop-extra";
        row.setState(origin, /applies after a restart/.test(origin));
        if (toggle) toggle.setAttribute("aria-checked", gbFlagIsOn(maps, id) ? "true" : "false");
        // No Clear for a flag this build does not know: main refuses the id.
        var can = has(maps.overrides, id) && !entry.gone && !entry.valueFlag;
        if (can && !clearBtn) {
          clearBtn = button("Clear", "cdbx-clear", function () {
            write(api.flagsUnset(id), function () {
              delete maps.overrides[id];
              toast("Cleared the override for " + id + " - restart to pick it up");
            }, "Could not clear " + id + ": ");
          });
          clearBtn.title = "Remove this override and follow your account again";
          clearBtn.setAttribute("aria-label", "Clear the override of flag " + id);
          row.aside.insertBefore(clearBtn, toggle);
        } else if (!can && clearBtn) {
          clearBtn.remove();
          clearBtn = null;
        }
      }

      // Value-carrying flags are never switches: a bare true would replace a
      // server-provided number/string/object with something meaningless.
      if (entry.valueFlag || entry.gone) {
        var current = entry.gone ? { value: has(maps.jsoncIds, id) ? maps.jsoncIds[id] : maps.overrides[id] }
          : maps.effective[id] || maps.server[id];
        var text = current && current.value !== undefined ? JSON.stringify(current.value) : "not set";
        chip = row.control(el("div", "cdbx-value", text));
        chip.title = text;
      } else {
        toggle = row.control(el("button", "cdbx-switch"));
        toggle.type = "button";
        toggle.setAttribute("role", "switch");
        toggle.setAttribute("aria-label", "feature flag " + id);
        toggle.disabled = !!entry.warn || locked;
        toggle.title = entry.warn ? entry.note : locked ? "Edit claude-desktop-extra.jsonc to change this flag" : "";
        toggle.addEventListener("click", function () {
          if (isBusy(toggle)) return;
          var next = toggle.getAttribute("aria-checked") !== "true";
          setBusy(toggle, true);
          write(api.flagsSet(id, next), function () {
            maps.overrides[id] = next;
            toast(id + " set to " + next + " - saved, restart to pick it up");
          }, "Could not save " + id + ": ");
        });
      }
      row.lock(locked);
      paint();
      painters.push({ id: id, node: row.node, paint: paint });
      return row;
    }

    // Stored overrides first, in catalogue order; ids the catalogue dropped last.
    var stored = {};
    Object.keys(maps.overrides).concat(Object.keys(maps.jsoncIds)).forEach(function (id) { stored[id] = true; });
    entries.filter(function (e) { return stored[e.id]; }).map(function (e) { return e.id; })
      .concat(Object.keys(stored).filter(function (id) { return !known[id]; }))
      .forEach(function (id) {
        syncYours(id);
        if (gbFlagRunning(maps, id) !== null) setOwed(id);
      });
    none.hidden = Object.keys(stored).length > 0;

    // Grouped by what the catalogue itself says about a flag: switch or value.
    [["switches", "Switches", false], ["values", "Values (read-only here)", true]].forEach(function (g) {
      var list = entries.filter(function (e) { return !!e.valueFlag === g[2]; });
      var sec = page.section({ id: g[0], title: g[1], open: false });
      catalogSection(page, sec, {
        all: list,
        shown: function () { return list; },
        hay: function (e) { return e.hay; },
        listed: function (e) { return saved(e.id); },
        draw: function (e) { return flagRow(e, sec.looseRow); }
      });
    });
  }

  // --- deployment panel ----------------------------------------------------
  //
  // 1P/3P is decided in the bootstrap before any window exists, so nothing here
  // takes effect before a full restart - the panel says so, and offers the
  // restart. Every write goes to files inside THIS profile's own config dir:
  // <userData>-3p/claude_desktop_config.json for the mode, and the applied entry
  // of <userData>-3p/configLibrary for the configuration. The main half explains
  // the precedence; what matters here is that a machine that got stuck in 3P can
  // be switched back with one click, and that the values the app boots from are
  // editable without root.

  var MODE_NAME = { "1p": "Personal - claude.ai account", "3p": "Third-party inference" };
  var MODE_SHORT = { "1p": "1P", "3p": "3P" };
  var DEPLOY_SENTENCES = {
    inferenceProvider: "Who runs your models; this key switches third-party mode on.",
    inferenceGatewayBaseUrl: "The web address of your gateway.",
    inferenceGatewayApiKey: "The key Claude sends to your gateway.",
    inferenceModels: "The models in the picker, one per line; the first is the default.",
    coworkEgressAllowedHosts: "The internet addresses that Cowork tasks may reach, one per line.",
    disableNonessentialTelemetry: "Stops usage reports that Claude does not need to work."
  };
  var DEPLOY_NOTE = "These are Claude's own deployment files, so there is no \"Reset this page\", and \"Reset all Extra settings\" leaves them alone.";

  function modeName(mode) {
    return MODE_NAME[mode] || "unknown";
  }

  // A stored secret is never sent to this page: the row shows that one exists and
  // typing a new value replaces it.
  function isSet(value) {
    return value !== undefined && value !== null && !(Array.isArray(value) && !value.length);
  }

  function showValue(entry, value) {
    if (!isSet(value)) return "";
    if (entry.kind === "lines" || entry.kind === "models") {
      // A model entry may be an object ({ name, labelOverride, ... }); show it as
      // one JSON line so it survives an edit and parses back on save.
      return (Array.isArray(value) ? value : [value]).map(function (v) {
        if (v !== null && typeof v === "object") {
          try { return JSON.stringify(v); } catch (e) { return String(v); }
        }
        return String(v);
      }).join("\n");
    }
    if (entry.kind === "json") {
      try { return JSON.stringify(value, null, 2); } catch (e) { return String(value); }
    }
    return String(value);
  }

  function renderDeploy(panel, target) {
    var page = framePage(panel, {
      kind: "deploy", target: target,
      lead: "Choose between your claude.ai account (1P) and your own AI provider (3P).",
      about: [
        "3P works with Bedrock, Vertex AI, Azure AI Foundry or any gateway that speaks Anthropic's API.",
        "Everything here is saved in this profile's own folder. No root rights and no company policy file are needed. If a company policy file exists, it wins and this page is read-only.",
        "A key you leave alone is not written to the file, and Claude uses its own default."
      ]
    });
    function unavailable(text) {
      page.wait(text, true);
      page.footer({ own: true, note: DEPLOY_NOTE });
    }
    if (!api || typeof api.deployRead !== "function") {
      unavailable("This build's preload does not expose the deployment bridge - reinstall to pick it up.");
      return;
    }
    page.wait("Reading the deployment configuration...");
    api.deployRead().then(function (state) {
      if (failed(state)) { unavailable("The deployment configuration is unavailable: " + reason(state)); return; }
      page.wait(null);
      drawDeploy(page, state, target);
    }, function (err) { unavailable("The deployment configuration is unavailable: " + errText(err)); });
  }

  function drawDeploy(page, state, target) {
    var values = (state.local && state.local.values) || {};
    var expected = state.expected;
    var managed = state.managed || {};
    var readOnly = !state.editable;
    var keyLock = readOnly ? "read-only while the managed policy file is active" : "";

    // --- where the configuration comes from --------------------------------
    if (managed.present && managed.usable) {
      page.notice("managed", { title: "A managed policy file is active",
        text: state.paths.etcFile + " is valid and replaces the local configuration entirely" +
          (managed.provider ? " (provider: " + managed.provider + ")" : "") + ". " +
          (managed.locksSignIn
            ? "It also pins third-party mode, so this machine cannot be switched to 1P."
            : managed.policyMode === "1p"
              ? "It also sets Claude.ai only, so third-party mode stays off; the values below are read-only while it is in place."
              : "You can still switch to 1P below; the values below are read-only while it is in place.") });
    } else if (managed.present) {
      page.notice("managed", { tone: "warn", title: "The managed policy file is being ignored",
        text: state.paths.etcFile + " " + (managed.error || "could not be read") + ". The local configuration below is used instead." });
    }
    if (state.local && state.local.unknown && state.local.unknown.length) {
      page.notice("unknown", { tone: "warn", title: "Keys this build does not know",
        text: "Claude ignores these keys in the file: " + state.local.unknown.join(", ") });
    }

    // --- the mode card -----------------------------------------------------
    var modeSec = page.section({ id: "mode", title: "Mode", count: false });
    var card = el("div", "cdbx-mode");
    var live = card.appendChild(el("div", "cdbx-mode-live"));
    live.appendChild(el("div", "cdbx-mode-now", "Running now: " + modeName(state.running)));
    live.appendChild(el("div", "cdbx-mode-path", state.paths.userData));
    var nextLine = live.appendChild(el("div", "cdbx-one cdbx-mode-next"));

    // Undoing the mode choice itself, with the same value upstream's own
    // setDeploymentMode takes. Without it, one click on 1P or 3P is permanent -
    // the key stays in the file and keeps overriding the stored configuration.
    var forget = card.appendChild(button("Forget mode", "cdbx-clear", function () {
      forget.disabled = true;
      api.deployMode("clear").then(function (res) {
        forget.disabled = false;
        if (failed(res)) { toast("Could not clear the saved mode: " + reason(res), true); return; }
        state.persisted = null;
        expected = res.expected || expected;
        syncMode();
        toast("The saved mode choice is gone - the stored configuration decides again");
      }, function (err) {
        forget.disabled = false;
        toast("Could not clear the saved mode: " + errText(err), true);
      });
    }));
    forget.title = "Forget the saved choice and let the stored configuration decide again";

    var seg = card.appendChild(el("div", "cdbx-seg"));
    seg.setAttribute("role", "group");
    seg.setAttribute("aria-label", "deployment mode");
    var segButtons = {};
    ["1p", "3p"].forEach(function (mode) {
      var b = segButtons[mode] = seg.appendChild(button(MODE_SHORT[mode], "cdbx-seg-b", function () {
        if (expected === mode) return;
        b.disabled = true;
        api.deployMode(mode).then(function (res) {
          b.disabled = false;
          if (failed(res)) { toast(reason(res), true); return; }
          expected = res.expected || mode;
          state.persisted = mode;
          syncMode();
          toast(expected === state.running
            ? "Back to " + modeName(expected) + " - no restart needed"
            : modeName(expected) + " selected - restart to switch");
        }, function (err) {
          b.disabled = false;
          toast("Could not switch mode: " + errText(err), true);
        });
      }));
      b.title = modeName(mode);
    });
    modeSec.item(card, "deployment mode 1p 3p personal claude.ai third-party inference running next start forget");

    function syncMode() {
      Object.keys(segButtons).forEach(function (mode) {
        segButtons[mode].setAttribute("aria-pressed", expected === mode ? "true" : "false");
      });
      var from = state.source === "managed" ? "the managed policy file"
        : state.source === "local" ? "the stored configuration"
        : "no stored configuration";
      nextLine.textContent = "Next start: " + modeName(expected) + " - decided from " + from +
        (state.persisted ? " and the saved deploymentMode \"" + state.persisted + "\"" : "");
      // A restart is owed while the saved choice and the running session disagree.
      oweRestart("Deployment mode", expected !== state.running);
      // Nothing saved, nothing to clear - and with an enterprise policy forcing
      // 3P the key would not be read anyway.
      forget.hidden = !state.persisted || !!state.locksSignIn;
    }
    syncMode();

    // The stored configurations upstream's own 3P Setup keeps. Applying none is
    // the non-destructive way out of 3P: every entry file stays on disk.
    var stored = (state.local && state.local.entries) || [];
    if (stored.length) {
      var pick = modeSec.row({ title: "Active configuration",
        sentence: "The stored third-party configuration in use; \"None\" starts 1P.",
        details: ["The stored third-party configurations of this profile. \"None\" leaves them on disk and boots 1P."] });
      var select = pick.control(selectBox("Active configuration", [{ value: "", text: "None" }].concat(stored.map(function (e) {
        return { value: e.id, text: (e.name || "unnamed") + " (" + e.id.slice(0, 8) + ")" };
      })), state.local.appliedId || "", function (id) {
        var broke = "Could not change the active configuration: ";
        select.disabled = true;
        api.deployApply(id).then(function (res) {
          select.disabled = false;
          if (failed(res)) {
            select.value = state.local.appliedId || "";
            toast(broke + reason(res), true);
            return;
          }
          toast("Active configuration changed - reloading the panel");
          page.redraw(true);
        }, function (err) {
          select.disabled = false;
          toast(broke + errText(err), true);
        });
      }));
    }

    // --- the keys ------------------------------------------------------------
    // The batch undo. Per-key "Clear" only exists on keys that ARE set, so
    // without this there is no way back from a handful of accidental toggles
    // other than finding each one again. Two clicks: it throws away real work.
    var clearAll = confirmButton("Clear all", function () {
      var n = Object.keys(values).length;
      return "Click again to clear " + n + (n === 1 ? " key" : " keys");
    }, function () {
      clearAll.disabled = true;
      api.deployClear().then(function (res) {
        clearAll.disabled = false;
        if (failed(res)) { toast("Nothing was cleared: " + reason(res), true); return; }
        toast(res.cleared
          ? "Cleared " + res.cleared + (res.cleared === 1 ? " key" : " keys") + " - the configuration is empty again"
          : "There was nothing to clear");
        page.redraw();
      }, function (err) {
        clearAll.disabled = false;
        toast("Nothing was cleared: " + errText(err), true);
      });
    });
    clearAll.title = "Remove every key from this configuration - the file and its name stay";
    var setSec = page.section({ id: "set", title: "Set", action: clearAll });
    var noneSet = setSec.body.appendChild(el("div", "cdbx-one", "Nothing is set. Claude Desktop uses its own defaults."));

    function currentProvider() {
      return values.inferenceProvider || (managed.usable ? managed.provider : null);
    }

    // The Ollama line under "Gateway base URL" (issue #377): asked of the main
    // side when the panel opens, when that key or the provider is saved, and
    // on "Check again". Main reads the address itself and asks only a gateway
    // on this machine; the answer is kept here, so drawing rows does not ask
    // again.
    var ollamaRes = null, ollamaSeq = 0;
    var painters = [], setRows = {}, version = 0;
    function ollamaApplies() {
      return currentProvider() === "gateway" && typeof api.deployOllama === "function";
    }
    function paintOllama(row) {
      var old = row.main.querySelector(".cdbx-deploy-ollama");
      if (old) old.remove();
      var t = deployOllamaText(ollamaRes);
      if (!t) return;
      var line = row.below(el("div", "cdbx-note cdbx-deploy-ollama" + (t.bad ? " cdbx-warn" : ""), t.text));
      var again = line.appendChild(button("Check again", "cdbx-clear", function () { again.disabled = true; probeOllama(); }));
      again.title = "Ask the Ollama server at this address again";
    }
    function repaintAll(key) {
      painters = painters.filter(function (p) { return p.row.node.isConnected; });
      painters.forEach(function (p) { if (p.key === key) p.paint(); });
    }
    function probeOllama() {
      var seq = ++ollamaSeq;
      function answer(res) {
        if (seq !== ollamaSeq) return;
        ollamaRes = res;
        repaintAll("inferenceGatewayBaseUrl");
      }
      if (!ollamaApplies()) { answer(null); return; }
      api.deployOllama().then(function (r) {
        answer(!failed(r) && r && r.ollama ? r.ollama : null);
      }, function () { answer(null); });
    }

    function rowState(entry, value) {
      if (entry.lock) return "read-only";
      if (keyLock) return keyLock;
      if (isSet(value)) {
        if (entry.kind === "secret") return "stored - type a new value to replace it";
        return "set in this configuration";
      }
      var bits = ["not set"];
      if (entry.dflt !== undefined) bits.push("Claude Desktop default: " + JSON.stringify(entry.dflt));
      return bits.join(" - ");
    }

    // One row of one key. Every control commits through the same save().
    function keyRow(entry, make) {
      var value = values[entry.key];
      var details = entry.lock ? ["Read-only: " + entry.lock + "."] : [];
      var sentence = DEPLOY_SENTENCES[entry.key] || noteSentence(entry.note);
      if (entry.note && entry.note !== sentence && entry.note + "." !== sentence) details.push(entry.note);
      details.push({ dl: [["Key", entry.key]], mono: true });
      var row = make({
        title: entry.label, sentence: sentence, details: details, keywords: entry.key,
        tags: [entry.scope === "3p" ? "3P" : entry.scope === "1p" ? "1P" : "1P + 3P"]
      });
      var clearBtn = null, control = null;
      var fixed = readOnly || !!entry.lock;

      function paint() {
        var v = values[entry.key];
        row.setState(rowState(entry, v));
        row.setValue(entry.kind === "secret" ? "" : isSet(v) ? showValue(entry, v) : "");
        var has = isSet(v) && !fixed;
        if (has && !clearBtn) {
          clearBtn = button("Clear", "cdbx-clear", function () { save(entry, null, row); });
          clearBtn.title = "Remove this key from the configuration file";
          clearBtn.setAttribute("aria-label", "Clear " + entry.key);
          row.aside.insertBefore(clearBtn, row.aside.firstChild);
        } else if (!has && clearBtn) {
          clearBtn.remove();
          clearBtn = null;
        }
        if (entry.kind === "bool") control.setAttribute("aria-checked", v === true ? "true" : "false");
        else if (entry.kind === "secret") {
          // The field itself never holds the credential; only the placeholder
          // says whether one is stored, so it has to follow.
          control.value = "";
          control.placeholder = isSet(v) ? "stored - type to replace" : "not set";
        } else if (entry.kind !== "enum" || isSet(v)) control.value = showValue(entry, v);
        else control.value = "";
        if (entry.key === "inferenceGatewayBaseUrl") paintOllama(row);
      }

      if (entry.kind === "bool") {
        control = row.control(el("button", "cdbx-switch"));
        control.type = "button";
        control.setAttribute("role", "switch");
        control.setAttribute("aria-label", entry.key);
        control.addEventListener("click", function () {
          save(entry, control.getAttribute("aria-checked") !== "true", row);
        });
      } else if (entry.kind === "enum") {
        var options = [{ value: "", text: "not set" }].concat(entry.options.map(function (o) { return { value: o, text: o }; }));
        // A stored value the catalog does not list (an old list, or a value
        // written by hand): show it instead of a blank select, so the user sees
        // what is stored and can replace it.
        if (isSet(value) && entry.options.indexOf(String(value)) < 0) {
          options.push({ value: String(value), text: String(value) + " (not accepted by this build)" });
        }
        control = row.control(selectBox(entry.label, options, isSet(value) ? String(value) : "", function (v) {
          save(entry, v || null, row);
        }));
      } else if (entry.kind === "lines" || entry.kind === "models" || entry.kind === "json") {
        var wrap = el("div", "cdbx-areawrap");
        control = wrap.appendChild(el("textarea", "cdbx-area"));
        control.rows = entry.kind === "json" ? 4 : 3;
        control.spellcheck = false;
        control.placeholder = entry.kind === "json" ? "{ }" : "one entry per line";
        control.setAttribute("aria-label", entry.label);
        var saveBtn = button("Save", "cdbx-clear", function () {
          saveBtn.disabled = true;
          save(entry, control.value.trim() ? control.value : null, row);
        });
        saveBtn.disabled = true;
        control.addEventListener("input", function () {
          saveBtn.disabled = control.value === showValue(entry, values[entry.key]);
        });
        if (!fixed) wrap.appendChild(saveBtn);
        row.below(wrap);
      } else {
        control = row.control(el("input", "cdbx-input"));
        control.type = entry.kind === "secret" ? "password"
          : (entry.kind === "int" || entry.kind === "num" ? "number" : "text");
        if (entry.kind === "num") control.step = "any";
        control.setAttribute("aria-label", entry.label);
        if (entry.kind === "secret") control.autocomplete = "off";
        else control.placeholder = entry.dflt !== undefined ? String(entry.dflt) : "not set";
        var commit = function () {
          var raw = control.value.trim();
          if (entry.kind === "secret") {
            if (!raw) return;                       // empty means "keep it"
            save(entry, raw, row);
            control.value = "";
            return;
          }
          if (raw === showValue(entry, values[entry.key])) return;
          save(entry, raw || null, row);
        };
        control.addEventListener("blur", commit);
        control.addEventListener("keydown", function (ev) {
          if (ev.key === "Enter") { ev.preventDefault(); commit(); }
        });
      }
      control.disabled = fixed;
      paint();
      painters.push({ key: entry.key, row: row, paint: paint });
      return row;
    }

    function save(entry, next, row) {
      if (readOnly || entry.lock) return;
      api.deploySet(entry.key, next).then(function (res) {
        if (failed(res)) {
          toast("Could not save " + entry.key + ": " + reason(res), true);
          repaintAll(entry.key);
          return;
        }
        if (res.unchanged) return;
        if (res.value === null || res.value === undefined) delete values[entry.key];
        else values[entry.key] = res.value;
        if (res.expected) { expected = res.expected; state.persisted = res.persisted; syncMode(); }
        if (res.source) state.source = res.source;
        // A new address or provider: the old answer is not shown under it
        // while the new one is asked.
        var asks = entry.key === "inferenceProvider" || entry.key === "inferenceGatewayBaseUrl";
        if (asks) ollamaRes = null;
        repaintAll(entry.key);
        row.flash();
        syncSet();
        // Only the provider changes which rows are listed.
        if (entry.key === "inferenceProvider") {
          var had = row.node.contains(document.activeElement);
          version++;
          page.sync();
          // Its row may have moved to the set keys: the focus goes with it.
          if (had && !row.node.isConnected && setRows[entry.key]) setRows[entry.key].node.querySelector("select").focus({ preventScroll: true });
        }
        if (asks) { repaintAll("inferenceGatewayBaseUrl"); probeOllama(); }
        toast(entry.key + (isSet(values[entry.key]) ? " saved" : " removed") + " - restart to apply");
      }, function (err) {
        toast("Could not save " + entry.key + ": " + errText(err), true);
      });
    }

    function syncSet() {
      var n = 0;
      state.keys.forEach(function (entry) {
        var on = isSet(values[entry.key]);
        if (on) n++;
        if (on && !setRows[entry.key]) setRows[entry.key] = keyRow(entry, setSec.row);
        else if (setRows[entry.key]) setRows[entry.key].show(on);
      });
      noneSet.hidden = n > 0;
      clearAll.hidden = !n || !state.editable;
      if (clearAll.hidden) clearAll.disarm();
      page.touch();
    }
    syncSet();

    var tools = page.body.appendChild(el("div", "cdbx-tools"));
    var allBox = tools.appendChild(el("label", "cdbx-check"));
    var allInput = allBox.appendChild(el("input"));
    allInput.type = "checkbox";
    allBox.appendChild(el("span", "", "Show keys for every provider"));
    allInput.checked = !!(target && target.filter);
    allInput.addEventListener("change", function () { version++; page.sync(); });

    // Provider-specific keys stay out of the way until they apply, which is what
    // keeps a gateway setup from scrolling past thirty Bedrock and Vertex
    // fields. A search finds them all.
    function listed(entry) {
      return !entry.only || allInput.checked || isSet(values[entry.key]) || entry.only === currentProvider();
    }
    state.groups.forEach(function (group) {
      var all = state.keys.filter(function (entry) { return entry.group === group.key; });
      if (!all.length) return;
      var sec = page.section({ id: "keys-" + group.key, title: group.label, open: false });
      catalogSection(page, sec, {
        all: all,
        shown: function () { return all.filter(listed); },
        hay: function (e) { return plain([e.key, e.label, e.note, e.lock].join(" ")); },
        listed: function (e) { return isSet(values[e.key]); },
        version: function () { return version; },
        draw: function (e) { return keyRow(e, sec.looseRow); }
      });
    });
    probeOllama();

    // --- the raw file --------------------------------------------------------
    var rawSec = page.section({ id: "file", title: "The file itself", open: false, count: false });
    var holder = el("div");
    var rawOpen = false;
    var rawToggle = holder.appendChild(button("Show the configuration file", "cdbx-btn", function () {
      rawOpen = !rawOpen;
      rawToggle.textContent = rawOpen ? "Hide the configuration file" : "Show the configuration file";
      rawBox.hidden = !rawOpen;
      if (!rawOpen) return;
      clear(rawBox);
      rawBox.appendChild(el("div", "cdbx-empty", "Reading..."));
      api.deployRaw().then(function (res) {
        clear(rawBox);
        if (failed(res)) {
          rawBox.appendChild(el("div", "cdbx-error", "Could not read the file: " + reason(res)));
          return;
        }
        var area = rawBox.appendChild(el("textarea", "cdbx-area cdbx-area-tall"));
        area.rows = 14;
        area.spellcheck = false;
        area.value = res.text;
        area.disabled = !res.editable;
        area.setAttribute("aria-label", "Configuration file");
        rawBox.appendChild(el("div", "cdbx-one",
          "Exactly what Claude reads; stored secrets show as \"" + state.keepToken + "\" and are written back unchanged."));
        rawBox.appendChild(foldBox("Unknown keys", ["An unknown key is rejected rather than silently dropped: " +
          "the same key would make a managed policy file be ignored whole."]));
        if (!res.editable) return;
        var saveRaw = rawBox.appendChild(button("Save the file", "cdbx-btn", function () {
          saveRaw.disabled = true;
          api.deploySaveRaw(area.value).then(function (r) {
            saveRaw.disabled = false;
            if (failed(r)) { toast("Not saved: " + reason(r), true); return; }
            toast("Configuration file saved - reloading the panel");
            page.redraw();
          }, function (err) {
            saveRaw.disabled = false;
            toast("Not saved: " + errText(err), true);
          });
        }));
      }, function (err) {
        clear(rawBox);
        rawBox.appendChild(el("div", "cdbx-error", "Could not read the file: " + errText(err)));
      });
    }));
    var rawBox = holder.appendChild(el("div", "cdbx-rawbox"));
    rawBox.hidden = true;
    rawSec.item(holder, "the file itself configuration raw json show edit save", null, false);

    var file = (state.local && state.local.file) || "";
    page.footer({ own: true, note: DEPLOY_NOTE, files: [
      { label: "Configuration", name: "deploy-config", path: file || state.paths.libDir, dir: !file },
      { label: "Deployment mode", name: "deploy-mode", path: state.paths.modeFile },
      { label: "Managed policy" + (managed.present ? "" : " (absent)"), name: "managed", path: state.paths.etcFile }
    ] });
  }

  // --- Custom Shortcuts page -------------------------------------------------
  var SC_NUMPAD_CODE_MAP = {
    NumpadDecimal: "numdec",
    NumpadAdd: "numadd",
    NumpadSubtract: "numsub",
    NumpadMultiply: "nummult",
    NumpadDivide: "numdiv",
    NumpadEnter: "Return"
  };
  var SC_PUNCT_CODE_MAP = {
    Minus: "-",
    Equal: "=",
    Comma: ",",
    Period: ".",
    Slash: "/",
    Backslash: "\\",
    Semicolon: ";",
    Quote: "'",
    Backquote: "`",
    BracketLeft: "[",
    BracketRight: "]"
  };
  var SC_NAMED_KEY_MAP = {
    Tab: "Tab",
    Backspace: "Backspace",
    Delete: "Delete",
    Insert: "Insert",
    Enter: "Return",
    ArrowUp: "Up",
    ArrowDown: "Down",
    ArrowLeft: "Left",
    ArrowRight: "Right",
    Home: "Home",
    End: "End",
    PageUp: "PageUp",
    PageDown: "PageDown",
    Escape: "Escape"
  };

  function shortcutModsFromEvent(ev) {
    var mods = [];
    if (ev.ctrlKey) mods.push("Ctrl");
    if (ev.altKey) mods.push("Alt");
    if (ev.shiftKey) mods.push("Shift");
    if (ev.metaKey) mods.push("Super");
    return mods;
  }

  function shortcutKeyTokenFromEvent(ev) {
    var key = typeof ev.key === "string" ? ev.key : "";
    var code = typeof ev.code === "string" ? ev.code : "";
    if (/^[a-zA-Z]$/.test(key)) return key.toUpperCase();
    if (/^Key([A-Z])$/.test(code)) return code.slice(3);
    if (/^Digit([0-9])$/.test(code)) return code.slice(5);
    if (/^[0-9]$/.test(key)) return key;
    if (/^F([1-9]|1[0-9]|2[0-4])$/i.test(key)) return "F" + key.slice(1);
    if (/^F([1-9]|1[0-9]|2[0-4])$/.test(code)) return code;
    if (/^Numpad([0-9])$/.test(code)) return "num" + code.slice(6);
    if (Object.prototype.hasOwnProperty.call(SC_NUMPAD_CODE_MAP, code)) return SC_NUMPAD_CODE_MAP[code];
    if (key === " " || code === "Space") return "Space";
    if (Object.prototype.hasOwnProperty.call(SC_NAMED_KEY_MAP, key)) return SC_NAMED_KEY_MAP[key];
    if (key === "+") return "Plus";
    if (/^[-=,./\\;'`[\]]$/.test(key)) return key;
    if (Object.prototype.hasOwnProperty.call(SC_PUNCT_CODE_MAP, code)) return SC_PUNCT_CODE_MAP[code];
    return key;
  }

  function shortcutFromKeyEvent(ev) {
    var key = typeof ev.key === "string" ? ev.key : "";
    var code = typeof ev.code === "string" ? ev.code : "";
    var mods = shortcutModsFromEvent(ev);
    var hasAnyMod = mods.length > 0;
    if (key === "AltGraph" || (typeof ev.getModifierState === "function" && ev.getModifierState("AltGraph"))) {
      return { altGr: true };
    }
    if (key === "Control" || key === "Shift" || key === "Alt" || key === "Meta" || key === "OS" || key === "Super") {
      return { modifierOnly: true, preview: mods.length ? mods.join("+") + "+" : "Press shortcut…" };
    }
    if (!hasAnyMod && (key === "Escape" || code === "Escape")) return { cancel: true };
    if (!hasAnyMod && (key === "Backspace" || key === "Delete" || code === "Backspace" || code === "Delete")) {
      return { clear: true };
    }
    var tok = shortcutKeyTokenFromEvent(ev);
    return { accelerator: mods.concat([tok]).join("+") };
  }

  // A key that is held: also a modifier alone, and left and right are two keys. By
  // ev.code; without one (an input method) by key and side. Names as parseHoldKey()
  // in js/custom_shortcuts_main.js reads them, also those it refuses with a reason.
  var SC_SIDED = { Control: "Ctrl", Shift: "Shift", Alt: "Alt" };
  function holdTokenFromEvent(ev) {
    var key = typeof ev.key === "string" ? ev.key : "", code = typeof ev.code === "string" ? ev.code : "";
    var m = /^(Control|Shift|Alt)(Left|Right)$/.exec(code);
    if (m) return m[2] + SC_SIDED[m[1]];
    if (!code && key === "AltGraph") return "RightAlt";
    if (!code && Object.prototype.hasOwnProperty.call(SC_SIDED, key)) return (ev.location === 2 ? "Right" : "Left") + SC_SIDED[key];
    if (/^(Meta|OS)/.test(code) || key === "Meta" || key === "OS" || key === "Super") return "Super";
    if (code === "ContextMenu" || key === "ContextMenu") return "Menu";
    if (/^(CapsLock|NumLock|ScrollLock|Pause|Insert)$/.test(code || key)) return code || key;
    return shortcutKeyTokenFromEvent(ev);
  }
  function isHoldModifier(tok) { return /^(Left|Right)(Ctrl|Shift|Alt)$/.test(tok); }

  function describeGlobalStatus(act) {
    if (!act || act.scope !== "global" || !act.accelerator) return "";
    var gs = act.globalStatus;
    if (!gs) return "";
    if (gs.registered === true) return "Global hotkey registered with the desktop session.";
    var inApp = act.globalOnly ? "." : "; in-app trigger still works.";
    if (gs.reason === "no-portal") {
      if (act.globalOnly) return "This desktop has no Global keys for apps; bind the command from Details in your compositor.";
      return "Global registration unavailable in this Wayland compositor; works in-app or via the compositor command in Details.";
    }
    if (gs.reason === "owned") {
      return act.accelerator + " is taken by " + gs.owner + ". Pick another key" +
        (gs.self ? "" : ", or free it in System Settings > Shortcuts") + inApp;
    }
    if (gs.reason === "undeliverable") return "Not set as a Global key. " + String(gs.detail || "");
    if (gs.reason === "in-use" || gs.reason === "registration-failed") {
      return "Global registration was refused (shortcut may already be held by another app)" + inApp;
    }
    return "Global registration inactive (" + String(gs.reason || "unavailable") + ")" + inApp;
  }

  // While a row records, main and the Quick write helper hold their own keys back. A row
  // that is taken out of the page, or a page that goes away, gets no blur event: `end`
  // is called then as well, and after 60 s, when main and the helper take their keys
  // back. Returns what stops the watching.
  function watchRecorder(pill, end) {
    function look() { if (!pill.isConnected || document.hidden) end(); }
    var timer = setInterval(look, 200), limit = setTimeout(end, 60000);
    document.addEventListener("visibilitychange", look);
    window.addEventListener("pagehide", end);
    return function () {
      clearInterval(timer);
      clearTimeout(limit);
      document.removeEventListener("visibilitychange", look);
      window.removeEventListener("pagehide", end);
    };
  }

  // A press of the mouse takes the focus before its click. A message that goes away
  // on that blur moves the page under the pointer, and the click is lost.
  var mouseHeld = false;
  document.addEventListener("mousedown", function () { mouseHeld = true; }, true);
  document.addEventListener("mouseup", function () { mouseHeld = false; }, true);
  function afterPress(fn) {
    if (!mouseHeld) { fn(); return; }
    document.addEventListener("mouseup", fn, { capture: true, once: true });
  }

  // One Quick write key in its frame row, filled again from every answer. `item` is
  // main's (holdState in js/custom_shortcuts_main.js), with all it has to say in
  // `note`: that goes into Details.
  var SC_HOLD = {
    dictate: { sentence: "Hold this key and speak; Claude types what you say.", said: "Hold this key and speak. Claude types what you say." },
    talk: { sentence: "Hold this key and say what you want written or changed.", said: "Hold this key and say what you want written or changed.", more: "The request can also rewrite the text you selected." },
    card: { sentence: "Hold this key to open a small box and type what you want.", said: "Hold this key for a small box where you type what you want." }
  };
  var SC_TOGGLES = "Press it to start, press it again to stop.";
  function holdRow(row, item, hk, notifyRecording, redraw) {
    var text0 = SC_HOLD[item.id] || { sentence: item.title, said: "" };
    var note = String(item.note || "");
    if (text0.said && note.indexOf(text0.said) === 0) note = note.slice(text0.said.length).trim();
    var more = [text0.more || "", note];
    if (item.id === "card" && item.key === "Right Alt") more.push("On keyboards where Right Alt is AltGr, you may prefer another key.");
    row.setSentence(text0.sentence);
    row.setDetails(more.filter(Boolean));
    row.setState(item.draft ? "not applied yet" : note.indexOf(SC_TOGGLES) >= 0 ? "press to start, press again to stop" : "");
    row.lock(!!item.locked);
    row.setValue(item.key + " quick write hold key dictate anywhere");

    var feedback = el("div", "cdbx-sc-err", item.error || "");
    feedback.id = "cdbx-sc-hold-err-" + item.id;
    feedback.setAttribute("role", "status");
    if (!item.error) feedback.style.display = "none";
    clear(row.extra);
    row.extra.appendChild(feedback);

    var shown = item.key + (item.isDefault ? " (default)" : "");
    var pill = el("div", "cdbx-sc-pill" + (item.error ? " cdbx-sc-bad" : "") + (item.editable ? "" : " cdbx-sc-locked"));
    pill.setAttribute("role", "button");
    pill.setAttribute("tabindex", item.editable ? "0" : "-1");
    pill.setAttribute("data-keyboard-shortcut-input", "");
    pill.setAttribute("aria-label", "Quick write key for " + item.title + ": " + shown);
    pill.setAttribute("aria-describedby", feedback.id);
    if (item.editable) pill.title = "Click, then press and let go of the key (Escape to cancel, Backspace for the default)";
    else {
      pill.setAttribute("aria-disabled", "true");
      pill.title = item.locked ? "Edit claude-desktop-extra.jsonc to change this" : hk.asking ? "Answer the open window first" : "This key cannot be changed here";
    }
    var text = el("span", "cdbx-sc-pill-text", shown);
    pill.appendChild(text);

    var recording = false, busy = false, down = [], silent = null, unwatch = null;
    function say(msg, warn) {
      feedback.className = warn ? "cdbx-sc-warn" : "cdbx-sc-err";
      feedback.textContent = msg;
      feedback.style.display = msg ? "" : "none";
      pill.classList.toggle("cdbx-sc-bad", !!msg && !warn);
    }
    function preview() {
      text.textContent = down.length ? down.map(function (t) { return t.replace(/^(Left|Right)(?=[A-Z])/, "$1 "); }).join(" + ") : "Press and let go…";
    }
    function onKey(ev) {
      if (!recording || !pill.isConnected) { stop(); return; }
      ev.preventDefault();
      ev.stopPropagation();
      if (typeof ev.stopImmediatePropagation === "function") ev.stopImmediatePropagation();
      if (silent) { clearTimeout(silent); silent = null; say("", true); }
      if (busy) return;
      var tok = holdTokenFromEvent(ev);
      if (ev.type === "keyup") {
        // The first key that is let go ends it; one pressed before it began does not count.
        if (down.indexOf(tok) < 0) return;
        var all = down.filter(isHoldModifier).concat(down.filter(function (t) { return !isHoldModifier(t); }));
        down = [];
        submit(all.join("+"));
        return;
      }
      if (ev.repeat) return;
      if (!down.length && (ev.key === "Escape" || ev.code === "Escape")) { say("", true); stop(); return; }
      if (!down.length && (ev.key === "Backspace" || ev.code === "Backspace")) { submit(""); return; }
      if (down.indexOf(tok) < 0) down.push(tok);
      preview();
    }
    function listen(on) {
      var f = on ? "addEventListener" : "removeEventListener";
      document[f]("keydown", onKey, true);
      document[f]("keyup", onKey, true);
    }
    function stop() {
      listen(false);
      if (silent) { clearTimeout(silent); silent = null; }
      if (unwatch) { unwatch(); unwatch = null; }
      if (!recording) return;
      recording = false;
      down = [];
      pill.classList.remove("cdbx-sc-recording");
      text.textContent = shown;
      notifyRecording(false);
    }
    function start() {
      if (!item.editable || busy || recording) return;
      recording = true;
      down = [];
      say("", true);
      pill.classList.add("cdbx-sc-recording");
      preview();
      // Listens at once; keys of Quick write itself come as soon as its helper let go.
      listen(true);
      notifyRecording(true);
      unwatch = watchRecorder(pill, stop);
      try { pill.focus({ preventScroll: true }); } catch (e) {}
      silent = setTimeout(function () {
        silent = null;
        if (recording) say("No key arrived. Your desktop may be using that key.", true);
      }, 5000);
    }
    // The row may have lost the focus while main looked at the key: then nobody ends it.
    function refused(msg) {
      busy = false;
      say(msg, false);
      if (!recording) return;
      if (pill.contains(document.activeElement)) preview(); else stop();
    }
    function submit(key) {
      if (busy) return;
      busy = true;
      api.customShortcutsHoldBind(item.id, key).then(function (res) {
        // The key was fine but could not be stored: main has ended the recording.
        if (failed(res) && res && res.ended === true) stop();
        if (failed(res)) { refused(reason(res)); return; }
        busy = false;
        stop();
        redraw(res, item.id);
      }, function (err) { refused((err && err.message) || String(err)); });
    }
    pill.addEventListener("click", start);
    pill.addEventListener("blur", function () {
      if (busy) return;
      stop();
      // A refusal goes with the focus; the row's own error stays.
      afterPress(function () { if (!recording && !busy) say(item.error || "", false); });
    });
    pill.addEventListener("keydown", function (ev) {
      if (recording || (ev.key !== "Enter" && ev.key !== " ") || ev.ctrlKey || ev.altKey || ev.metaKey || ev.shiftKey) return;
      ev.preventDefault();
      ev.stopPropagation();
      start();
    });
    if (item.canReset) {
      // Where the key cannot be changed, a stored one can still be removed.
      var clr = el("button", "cdbx-sc-clear", "\u00d7");
      clr.type = "button";
      clr.setAttribute("aria-label", item.editable ? "Back to the default key for " + item.title : "Remove your own key for " + item.title);
      clr.title = item.editable ? "Back to the default" : "Remove your own key";
      clr.addEventListener("mousedown", function (ev) { ev.preventDefault(); ev.stopPropagation(); });
      clr.addEventListener("keydown", function (ev) { if (!recording) ev.stopPropagation(); });
      clr.addEventListener("click", function (ev) {
        ev.preventDefault();
        ev.stopPropagation();
        stop();
        submit("");
      });
      pill.appendChild(clr);
    }
    clear(row.aside);
    row.control(pill);
  }

  // Custom shortcuts' switch, also a row of the Community page: the one spec both
  // pages build it from. `over`: the title and the texts of the page that asks.
  function customShortcutsSpec(over) {
    return Object.assign({
      title: "Custom shortcuts",
      ariaLabel: "enable custom keyboard shortcuts",
      read: "customShortcutsRead",
      write: "customShortcutsSet",
      isOn: function (res) { return res.enabled === true; },
      state: function (on, res) {
        var n = res && typeof res.boundCount === "number" ? res.boundCount : 0;
        return n ? n + (n === 1 ? " key set" : " keys set") : "no keys set";
      },
      writeArg: function (next) { return next; },
      toast: function (next) {
        return next
          ? "Custom shortcuts on - configured keys are active now"
          : "Custom shortcuts off - configured keys stay saved but inactive";
      },
      errorPrefix: "Could not change custom shortcuts: "
    }, over);
  }

  // What an action's Details say on top of the desktop's own note and the command.
  var SC_MORE = {
    sendNow: ["It clicks \"Send now\" on the queued message."],
    cancelQuickWrite: [
      "For when another app takes Escape. It works while you hold the Quick write key, after you let go, and with a card open.",
      "It is global only: other apps do not get this key at any time, not only while you dictate."],
    stopComputerUse: [
      "For desktops where Escape does not stop it, for example GNOME and niri, or when you want another key.",
      "It is global only: other apps do not get this key at any time, not only while Claude works."],
    prevOwnMessage: [
      "For chats only, not for Code or Cowork sessions. Where Anthropic's own jump keys (Alt+Up and Alt+Down) are on, it leaves the keys to them.",
      "Alt+Up as an In-app key is also taken inside other text editors of the page."],
    nextOwnMessage: ["For chats only, not for Code or Cowork sessions. Where Anthropic's own jump keys (Alt+Up and Alt+Down) are on, it leaves the keys to them."],
    exportChat: ["It needs Export a chat, in Settings > Extra > Community. For chats only, not for Code or Cowork sessions."],
    autoReadAloud: ["It flips the switch Read replies aloud in Settings > Extra > Community. When that is set in your overrides file, the key only says so."]
  };
  var SC_LINKS = [{ text: "Settings > Extra > Community", kind: "features", section: "chat" }];

  // The row about Global keys: what this desktop gives, from main's session summary.
  function scDesktop(sess) {
    var names = { kde: "KDE Plasma", gnome: "GNOME", hyprland: "Hyprland" };
    var kind = sess.isWayland ? "Wayland" : sess.sessionType === "xwayland" ? "XWayland" : "X11";
    var out = { title: (names[sess.family] || sess.desktop || "This desktop") + " (" + kind + ")", pill: ["action", "Needs a step"] };
    if (sess.sessionType === "xwayland") out.sentence = "In-app keys work here; Global keys fire only while an X11 window has the focus.";
    else if (!sess.isWayland) out.sentence = "";
    else if (sess.portalAvailable === false && !sess.globalSupported) out.sentence = "In-app keys work here; for a Global key, bind its command in your compositor.";
    else if (sess.family === "hyprland") out.sentence = "In-app keys work here; Global keys need a bind in your Hyprland configuration.";
    else if (sess.family === "gnome") out.sentence = "In-app keys work here; GNOME asks once before a Global key works.";
    else if (sess.family === "kde" && sess.globalSupported) out.sentence = "";
    else { out.pill = ["unknown", "Depends"]; out.sentence = "In-app keys work here; Global keys depend on your compositor."; }
    if (!out.sentence) { out.pill = ["ok", "Supported"]; out.sentence = "In-app and global keys both work here."; }
    return out;
  }

  function renderShortcuts(panel, target) {
    // A search result of the settings dialog names one row by its action.
    if (target && target.actionId) target = { rowKey: target.actionId };
    var page = framePage(panel, {
      kind: "shortcuts", target: target,
      lead: "Set your own keys for voice, Read aloud, chats, Send now, Quick write and stopping Claude.",
      about: [
        "These keys are separate from the shortcuts under Settings > Desktop app, which stay as Anthropic ships them.",
        "Click a key field and press the keys you want. Escape cancels, Backspace clears.",
        "In-app works while a Claude window has the focus; Global works in every app."
      ]
    });
    page.footer({});

    if (!api || typeof api.customShortcutsRead !== "function") {
      page.wait("This build's preload does not expose the custom shortcuts bridge - reinstall to pick it up.", true);
      return;
    }
    page.wait("Loading custom shortcuts...");

    var toggle = null, actSec = null, holdSec = null, deskSec = null, deskRow = null;
    var actRows = {}, holdRows = {}, holdLine = null, holdBar = null, holdTimer = null;

    function newRow(sec, id, title, caution) {
      var row = sec.row({ title: title, caution: caution, key: id, keywords: "shortcut hotkey" });
      row.node.setAttribute("data-sc-action", id);
      row.extra = row.below(el("div"));
      return row;
    }

    // Quick write's own rows: drawn from every answer, and again by themselves while
    // the desktop asks the user about the keys.
    function drawHold(hk, focusId) {
      if (holdTimer) { clearTimeout(holdTimer); holdTimer = null; }
      var at = document.activeElement && holdSec && holdSec.node.contains(document.activeElement) ? document.activeElement.closest("[data-sc-action]") : null;
      var id = focusId ? "hold-" + focusId : at && at.getAttribute("data-sc-action");
      if (!hk) {
        if (holdSec) holdSec.remove();
        holdSec = holdLine = holdBar = null;
        holdRows = {};
        return;
      }
      if (!holdSec) holdSec = page.section({ id: "hold", title: "Quick write keys", count: false, before: deskSec });
      if (holdLine) holdLine.remove();
      holdLine = null;
      if (hk.line) holdLine = holdSec.body.insertBefore(el("div", "cdbx-one cdbx-sc-hold-line", hk.line), holdSec.body.firstChild);

      var seen = {};
      (Array.isArray(hk.rows) ? hk.rows : []).forEach(function (item) {
        var row = holdRows[item.id] || (holdRows[item.id] = newRow(holdSec, "hold-" + item.id, item.title));
        seen[item.id] = true;
        row.show(true);
        holdRow(row, item, hk, notifyRecording, redrawHold);
      });
      Object.keys(holdRows).forEach(function (k) { if (!seen[k]) holdRows[k].show(false); });

      if (holdBar) holdBar.remove();
      holdBar = null;
      if (Object.keys(seen).length && hk.confirm && hk.editable && (hk.dirty || hk.asking || hk.message)) {
        holdBar = holdSec.body.appendChild(el("div", "cdbx-sc-foot cdbx-sc-hold-bar"));
        if (hk.dirty || hk.asking) {
          var btn = button(hk.asking ? "Waiting for " + hk.desktop + "'s window..." : "Apply (" + hk.desktop + " asks once)", "cdbx-btn cdbx-sc-hold-apply", function () {
            if (btn.getAttribute("aria-disabled") === "true") return;
            btn.setAttribute("aria-disabled", "true");
            api.customShortcutsHoldApply().then(redrawHold, function (err) { redrawHold({ ok: false, error: errText(err) }); });
          });
          if (hk.asking) btn.setAttribute("aria-disabled", "true");
          holdBar.appendChild(btn);
        }
        var said = holdBar.appendChild(el("span", "cdbx-sc-said", hk.message && !hk.asking ? hk.message.text : ""));
        said.setAttribute("role", "status");
      }
      var back = id ? holdSec.node.querySelector('[data-sc-action="' + id + '"] .cdbx-sc-pill[tabindex="0"]') : null;
      if (back) try { back.focus({ preventScroll: true }); } catch (e) {}
      if (hk.asking) holdTimer = setTimeout(readHold, 1000);
      page.touch();
    }
    function redrawHold(res, rowId) {
      if (failed(res)) { toast("Quick write keys: " + reason(res), true); readHold(); return; }
      // The actions and the switch read the same state.
      draw(res);
      var again = holdSec && holdSec.node.querySelector('[data-sc-action="hold-' + rowId + '"] .cdbx-sc-pill[tabindex="0"]');
      if (again) try { again.focus({ preventScroll: true }); } catch (e) {}
    }
    // Not under the user's hands.
    function recordingHold() { return !!holdSec && !!holdSec.node.querySelector(".cdbx-sc-recording"); }
    function readHold() {
      holdTimer = null;
      if (!page.live() || typeof api.customShortcutsHoldRead !== "function" || recordingHold()) return;
      api.customShortcutsHoldRead().then(function (res) {
        if (!failed(res) && page.live() && !recordingHold()) drawHold(res.holdKeys);
      }, function () {});
    }

    function notifyRecording(active) {
      if (typeof api.customShortcutsRecording === "function") {
        api.customShortcutsRecording(active === true).catch(function () {});
      }
    }

    // One action: the row stays, so an open Details stays open; its controls and
    // texts are those of this answer.
    function drawAction(act, state) {
      var row = actRows[act.id] || (actRows[act.id] = newRow(actSec, act.id, act.title,
        act.globalOnly ? "Other apps cannot use this key while it is set." : ""));
      var cmd = (state.cliCommand || "claude-desktop") + " " + (state.cliFlag || "--trigger-shortcut") + " " + act.slug;
      var code = codeBlock(cmd, "CLI command for " + act.title);
      row.setSentence(act.description);
      row.setDetails([act.note || ""].concat(SC_MORE[act.id] || [], ["Command for your compositor:", code]), SC_LINKS);
      row.lock(!!act.locked);
      row.setValue((act.accelerator || "") + " " + act.slug);

      var gs = act.globalStatus;
      var gMsg = state.enabled ? describeGlobalStatus(act) : "";
      var fine = !!gMsg && !!gs && gs.registered === true;
      row.setState(fine ? "Global key registered" : "");
      clear(row.extra);
      clear(row.aside);
      if (gMsg && !fine) row.extra.appendChild(el("div", "cdbx-sc-warn", gMsg));
      var feedback = row.feedback = row.extra.appendChild(el("div", "cdbx-sc-err"));
      feedback.setAttribute("role", "status");
      feedback.style.display = "none";

    var scopeSel = el("select", "cdbx-select cdbx-sc-scope");
    scopeSel.setAttribute("aria-label", "Scope for " + act.title);
    var optApp = el("option", null, "In-app");
    optApp.value = "app";
    var optGlobal = el("option", null, "Global");
    optGlobal.value = "global";
    if (!act.globalOnly) scopeSel.appendChild(optApp);
    scopeSel.appendChild(optGlobal);
    scopeSel.value = act.scope === "global" ? "global" : "app";
    scopeSel.disabled = !!(act.locked || act.globalOnly);
    if (act.globalOnly) scopeSel.title = "This action works as a Global shortcut only";
    if (act.locked) scopeSel.title = "Edit claude-desktop-extra.jsonc to change this";
    scopeSel.addEventListener("change", function () {
      if (act.locked || typeof api.customShortcutsScope !== "function") return;
      var nextScope = scopeSel.value === "global" ? "global" : "app";
      scopeSel.disabled = true;
      api.customShortcutsScope(act.id, nextScope).then(function (res) {
        if (failed(res)) {
          scopeSel.disabled = false;
          scopeSel.value = act.scope === "global" ? "global" : "app";
          feedback.className = "cdbx-sc-err";
          feedback.textContent = reason(res);
          feedback.style.display = "";
          return;
        }
        draw(res);
      }, function (err) {
        scopeSel.disabled = false;
        scopeSel.value = act.scope === "global" ? "global" : "app";
        feedback.className = "cdbx-sc-err";
        feedback.textContent = (err && err.message) ? err.message : String(err);
        feedback.style.display = "";
      });
    });
    row.control(scopeSel);

    var pill = el("div", "cdbx-sc-pill" + (act.accelerator ? "" : " cdbx-sc-unset") + (act.locked ? " cdbx-sc-locked" : ""));
    pill.setAttribute("role", "button");
    pill.setAttribute("tabindex", act.locked ? "-1" : "0");
    pill.setAttribute("data-keyboard-shortcut-input", "");
    pill.setAttribute("data-action-id", act.id);
    pill.setAttribute("aria-label", "Shortcut for " + act.title + ": " + (act.accelerator || "not set"));
    if (act.locked) {
      pill.setAttribute("aria-disabled", "true");
      pill.title = "Edit claude-desktop-extra.jsonc to change this";
    } else {
      pill.title = "Click and press your shortcut (Escape to cancel, Backspace to clear)";
    }

    var pillText = el("span", "cdbx-sc-pill-text", act.accelerator || "Click to record");
    pill.appendChild(pillText);

    var recording = false;
    var busy = false;
    var captureAttached = false;
    var unwatch = null;

    function setPillError(msg, warnOnly) {
      pill.classList.toggle("cdbx-sc-bad", !warnOnly);
      feedback.className = warnOnly ? "cdbx-sc-warn" : "cdbx-sc-err";
      feedback.textContent = msg;
      feedback.style.display = msg ? "" : "none";
    }

    function handleCaptureKey(ev) {
      if (!recording || !pill.isConnected) {
        detachCapture();
        recording = false;
        return;
      }
      if (act.locked) return;
      ev.preventDefault();
      ev.stopPropagation();
      if (typeof ev.stopImmediatePropagation === "function") ev.stopImmediatePropagation();
      if (ev.repeat) return;
      var parsed = shortcutFromKeyEvent(ev);
      if (parsed.altGr) {
        setPillError("AltGr cannot be used in a custom shortcut", false);
        return;
      }
      if (parsed.cancel) {
        pill.classList.remove("cdbx-sc-bad");
        feedback.style.display = "none";
        stopRecording();
        try { pill.blur(); } catch (e) {}
        return;
      }
      if (parsed.clear) {
        submitBind("");
        return;
      }
      if (parsed.modifierOnly) {
        pillText.textContent = parsed.preview;
        return;
      }
      submitBind(parsed.accelerator);
    }

    function attachCapture() {
      if (captureAttached) return;
      captureAttached = true;
      document.addEventListener("keydown", handleCaptureKey, true);
      unwatch = watchRecorder(pill, stopRecording);
    }

    function detachCapture() {
      if (!captureAttached) return;
      captureAttached = false;
      document.removeEventListener("keydown", handleCaptureKey, true);
      if (unwatch) { unwatch(); unwatch = null; }
    }

    function stopRecording() {
      detachCapture();
      if (!recording) return;
      recording = false;
      pill.classList.remove("cdbx-sc-recording");
      pillText.textContent = act.accelerator || "Click to record";
      notifyRecording(false);
    }

    function startRecording() {
      if (act.locked || busy) return;
      recording = true;
      attachCapture();
      pill.classList.add("cdbx-sc-recording");
      pill.classList.remove("cdbx-sc-bad");
      feedback.style.display = "none";
      pillText.textContent = "Press shortcut…";
      notifyRecording(true);
      try { pill.focus({ preventScroll: true }); } catch (e) { try { pill.focus(); } catch (e2) {} }
    }

    function submitBind(accel) {
      if (busy || typeof api.customShortcutsBind !== "function") return;
      busy = true;
      api.customShortcutsBind(act.id, accel).then(function (res) {
        busy = false;
        if (failed(res)) {
          setPillError(reason(res), false);
          if (recording) pillText.textContent = "Press shortcut…";
          return;
        }
        recording = false;
        detachCapture();
        notifyRecording(false);
        var warn = res.warning || "";
        draw(res);
        if (warn) {
          var line = actRows[act.id] && actRows[act.id].feedback;
          if (line) {
            line.className = "cdbx-sc-warn";
            line.textContent = warn;
            line.style.display = "";
          }
        }
      }, function (err) {
        busy = false;
        setPillError((err && err.message) ? err.message : String(err), false);
        if (recording) pillText.textContent = "Press shortcut…";
      });
    }

    pill.addEventListener("click", function () {
      if (act.locked || busy) return;
      if (!recording) startRecording();
    });
    pill.addEventListener("blur", function () {
      stopRecording();
      if (!busy) afterPress(function () {
        if (recording || busy) return;
        pill.classList.remove("cdbx-sc-bad");
        feedback.style.display = "none";
      });
    });
    pill.addEventListener("keydown", function (ev) {
      if (act.locked || recording) return;
      if ((ev.key === "Enter" || ev.key === " ") && !ev.ctrlKey && !ev.altKey && !ev.metaKey && !ev.shiftKey) {
        ev.preventDefault();
        ev.stopPropagation();
        startRecording();
      }
    });

    if (act.accelerator && !act.locked) {
      var clr = el("button", "cdbx-sc-clear", "×");
      clr.type = "button";
      clr.setAttribute("aria-label", "Clear shortcut for " + act.title);
      clr.title = "Clear shortcut";
      clr.addEventListener("mousedown", function (ev) {
        ev.preventDefault();
        ev.stopPropagation();
      });
      clr.addEventListener("click", function (ev) {
        ev.preventDefault();
        ev.stopPropagation();
        if (busy) return;
        stopRecording();
        submitBind("");
      });
      pill.appendChild(clr);
    }

      row.control(pill);
    }

    // The Global keys row: main's own note first, then what other desktops need.
    function drawDesktop(state) {
      var sess = state.session || {}, d = scDesktop(sess);
      if (!deskRow) {
        deskRow = deskSec.row({ title: d.title, keywords: "sway hyprland gnome umbriel wayfire portal compositor bind trigger-shortcut session" });
      }
      var bind = codeBlock("bindsym Ctrl+Alt+J exec " + (state.cliCommand || "claude-desktop") + " " + (state.cliFlag || "--trigger-shortcut") + " stop-computer-use");
      deskRow.setPill(d.pill[0], d.pill[1]);
      deskRow.setSentence(d.sentence);
      deskRow.setDetails([
        sess.note || "In-app shortcuts work inside focused Claude windows on X11, XWayland, and Wayland.",
        "On other desktops a global key may need one step in the compositor's settings: bind the command of the action (in its Details above), for example in sway:",
        bind,
        "GNOME asks once for permission. Hyprland, Umbriel and Wayfire need a bind of their own; the row then shows the exact line for your desktop."
      ]);
    }

    function draw(state) {
      if (!actSec) {
        page.wait(null);
        var sw = page.section({ id: "switch", title: "Custom shortcuts", count: false });
        toggle = sw.toggle(customShortcutsSpec({
          sentence: "Turns on the keys you set under Actions.",
          details: ["Setting a key switches this on. Off keeps your keys saved but unused. The Quick write keys do not depend on it."],
          keywords: "shortcut hotkey keybind switch status",
          // The rows below say what is registered, which the switch decides.
          settled: function () { api.customShortcutsRead().then(function (res) { if (!failed(res) && page.live()) draw(res); }, function () {}); }
        }));
        actSec = page.section({ id: "actions", title: "Actions" });
        deskSec = page.section({ id: "global", title: "Global keys on this desktop", open: false, count: false });
      } else if (toggle) toggle.refresh();
      (Array.isArray(state.actions) ? state.actions : []).forEach(function (act) { drawAction(act, state); });
      // The keys of Quick write, on their own: the switch above is not for them.
      drawHold(state.holdKeys);
      drawDesktop(state);
      page.touch();
    }

    api.customShortcutsRead().then(function (res) {
      if (failed(res)) { page.wait("Custom shortcuts unavailable: " + reason(res), true); return; }
      draw(res);
      // What the desktop can do is not known yet: the helper has a look, without
      // touching anything.
      if (res.holdKeys && res.holdKeys.provider === "extra" && !res.holdKeys.looked) readHold();
    }, function (err) { page.wait("Custom shortcuts unavailable: " + errText(err), true); });
  }

  var PANELS = {
    themes: renderThemes,
    features: renderFeatures,
    cowork: renderCowork,
    cu: renderCu,
    models: renderModels,
    shortcuts: renderShortcuts,
    flags: renderFlags,
    deploy: renderDeploy
  };

  // --- mounting ------------------------------------------------------------

  // {dialog, container, rowTag, rows, header, list, items, panel, pane,
  //  paneDisplay, selection}. `items` are {cell, control} pairs: the cell is what
  //  the list holds and what is clicked, the control is what carries the look.
  var mounted = null;

  // Give the borrowed selection state back: our item drops what it took and the
  // upstream row that was selected when the user came to Extra gets it back. Both
  // sides are guarded - React may have replaced either node in the meantime.
  function releaseSelection() {
    var s = mounted && mounted.selection;
    if (!s) return;
    mounted.selection = null;
    if (s.fallback) {
      s.item.classList.remove("cdbx-sel-fb");
      return;
    }
    s.add.forEach(function (c) { s.item.classList.remove(c); });
    s.drop.forEach(function (c) { s.item.classList.add(c); });
    s.attrs.forEach(function (a) { s.item.removeAttribute(a.name); });
    if (s.node && s.node.isConnected) {
      s.add.forEach(function (c) { s.node.classList.add(c); });
      s.drop.forEach(function (c) { s.node.classList.remove(c); });
      s.attrs.forEach(function (a) { s.node.setAttribute(a.name, a.value); });
    }
  }

  // Take the real selected look over to our item. The look lives on the row's
  // CONTROL (the button), which is what `item` is here. Without a computable diff
  // we do NOT invent a pill - a subtle outline of our own says "this one" without
  // pretending to be upstream's.
  function selectOurs(item) {
    releaseSelection();
    if (!mounted) return;
    // Re-scan every group: the row selected right now may well live in a group
    // other than the one findNav measured, and React may have replaced nodes.
    var rows = mounted.rows;
    if (mounted.container && mounted.container.isConnected) {
      var wide = selectionRows(mounted.container, mounted.rowTag);
      if (wide.length < 2) wide = selectionRows(mounted.container, null);
      // The re-scan only replaces what we know if it is no narrower - and the
      // comparison has to be like for like. `wide` holds rows of the major tag
      // only, on purpose: a differently shaped row (the organization link) would
      // otherwise read as a second deviation and make the diff ambiguous. So it
      // is measured against the rows of that same tag, not against every row.
      var sameTag = 0;
      for (var r = 0; r < rows.length; r++) {
        if (rows[r].tagName === mounted.rowTag) sameTag++;
      }
      if (wide.length >= sameTag) rows = wide;
    }
    var hit = findSelected(rows);
    if (!hit || (!hit.add.length && !hit.drop.length && !hit.attrs.length)) {
      diag("no-seldiff", "[ExtraSettings] no selected-row class diff could be computed in this nav - " +
        "Extra marks its active item with its own outline");
      item.classList.add("cdbx-sel-fb");
      mounted.selection = { fallback: true, item: item };
      return;
    }
    hit.add.forEach(function (c) { item.classList.add(c); hit.node.classList.remove(c); });
    hit.drop.forEach(function (c) { item.classList.remove(c); hit.node.classList.add(c); });
    hit.attrs.forEach(function (a) { item.setAttribute(a.name, a.value); hit.node.removeAttribute(a.name); });
    mounted.selection = {
      fallback: false, item: item, node: hit.node,
      add: hit.add, drop: hit.drop, attrs: hit.attrs
    };
  }

  function restoreUpstream() {
    leavePage();
    if (!mounted) return;
    if (mounted.panel) mounted.panel.remove();
    if (mounted.pane && mounted.pane.isConnected) {
      mounted.pane.style.display = mounted.paneDisplay;
    }
    mounted.panel = null;
    mounted.pane = null;
    releaseSelection();
  }

  // Settings can be closed while an answer is on its way: `mounted` stays until the
  // next dialog, and there is nothing left to draw into.
  function dialogOpen() { return !!mounted && mounted.dialog.isConnected; }
  // Upstream rendered its Settings page again: our panel went with it, or the page we
  // hid is another element now and shows next to our panel.
  function paneLost() {
    return !!(mounted && mounted.panel) && !(mounted.panel.isConnected && mounted.pane && mounted.pane.isConnected);
  }

  // Upstream's tabs scroll sideways in a strip of their own and only follow its own
  // tab. Ours is brought into view by the strip's scrollLeft alone: scrollIntoView()
  // would move the boxes around the strip as well.
  function revealTab(tab) {
    if (tab.getAttribute("role") !== "tab") return;
    for (var s = tab.parentElement; s && !s.contains(mounted.pane); s = s.parentElement) {
      if (s.scrollWidth <= s.clientWidth || getComputedStyle(s).overflowX === "visible") continue;
      var t = tab.getBoundingClientRect(), b = s.getBoundingClientRect();
      // Its edges fade out: a tab there is not in view.
      var edge = Math.min(48, Math.max(0, (b.width - t.width) / 2));
      if (t.left < b.left + edge || t.right > b.right - edge) s.scrollLeft += t.left + t.width / 2 - b.left - b.width / 2;
      return;
    }
  }

  function show(kind, item, target) {
    if (!dialogOpen()) return;
    if (paneLost()) {
      diag("remount", "[ExtraSettings] the settings page was rendered again under the Extra panel (" +
        (mounted.panel.isConnected ? "its content" : "the panel with it") + ") - mounting again");
      restoreUpstream();
    }
    var pane = mounted.panel
      ? mounted.pane
      : findPane(mounted.dialog, mounted.container, mounted.rows);
    if (!pane) {
      diag("no-pane", "[ExtraSettings] found the settings nav but no content pane to take over - Extra is inert in this modal");
      toast("This settings dialog has an unexpected layout - use Ctrl+Shift+T for themes.", true);
      return;
    }
    if (!mounted.panel) {
      mounted.pane = pane;
      mounted.paneDisplay = pane.style.display;
      pane.style.display = "none";
      mounted.panel = el("div", "cdbx-panel");
      // A deep link waits for its row, but not once the user does something here.
      // Capture: a link on the page sets its own goal after that.
      ["pointerdown", "keydown", "wheel", "input"].forEach(function (name) {
        mounted.panel.addEventListener(name, function () { if (framed) framed.goal = null; }, { capture: true, passive: true });
      });
      // A click on a headline label replays the quick sheen sweep; nothing else.
      mounted.panel.addEventListener("click", function (ev) {
        var t = ev.target;
        var h = t && t.closest ? t.closest(".cdbx-sec-h") : null;
        if (!h || !mounted.panel.contains(h) || (t.closest(".cdbx-sec-n, button, input, select, a"))) return;
        h.classList.remove("cdbx-sheen-play");
        void h.offsetWidth;
        h.classList.add("cdbx-sheen-play");
        h.addEventListener("animationend", function done() {
          h.classList.remove("cdbx-sheen-play");
          h.removeEventListener("animationend", done);
        });
      });
      pane.parentElement.insertBefore(mounted.panel, pane.nextSibling);
      // Only possible once the panel is IN the document: it measures the modal.
      paintSurface(mounted.panel);
    }
    selectOurs(item.control);
    revealTab(item.control);
    framed = null;
    var render = PANELS[kind] || renderThemes;
    render(mounted.panel, target);
    if (!target) mounted.panel.scrollTop = 0;
  }

  // --- upstream Settings modal search integration --------------------------
  // Upstream's Settings modal renders a search input (`input[data-settings-search]`)
  // backed by a Base UI Popover (`SettingsNavSearch`) in document.body. Its
  // results box is `<div id="<A>" tabindex="-1">` immediately after `<p role="status">`,
  // and `input[aria-controls]` points to `<A>` whenever upstream has >= 1 match.
  //
  // We hook that input via event delegation on the dialog (survives React
  // swapping the placeholder input for the lazy-loaded combobox), append our
  // matching Extra sections/settings/themes/shortcuts/models/deployment keys/
  // feature flags inside the same scrolling listbox, and hide (never remove)
  // upstream's "No matching settings" empty state when Extra has matches.

  var EXTRA_SEARCH_SECTIONS = {
    themes: {
      title: "Themes",
      keywords: "theme themes color scheme palette dark light backdrop wallpaper overlay appearance spinner"
    },
    features: {
      title: "Community",
      keywords: "community extra optional switches tweaks customization features"
    },
    cowork: {
      title: "Cowork (Linux)",
      keywords: "cowork linux vm kvm tpm device key dispatch cloud local qemu ovmf virtiofsd vsock"
    },
    cu: {
      title: "Computer Use",
      keywords: "computer use linux desktop control screen screenshots mouse keyboard glow cursor background display"
    },
    models: {
      title: "Models",
      keywords: "models custom provider endpoint deepseek openrouter gateway api key web search subagent"
    },
    shortcuts: {
      title: "Custom Shortcuts",
      keywords: "keyboard shortcuts hotkey keybind voice mode read aloud speech tts global compositor quick write hold keys dictate jump own message export chat replies"
    },
    flags: {
      title: "Anthropic",
      keywords: "anthropic feature flags growthbook rollout overrides experiments"
    },
    deploy: {
      title: "Deployment",
      keywords: "deployment 1p 3p personal enterprise third-party managed settings bedrock vertex foundry inference gateway proxy"
    }
  };

  var EXTRA_SEARCH_STATIC = [
    // Community - Chat
    { kind: "features", title: "Read replies aloud", rowTitle: "Read replies aloud",
      keywords: "auto read aloud speech tts voice speak listen replies automatically" },
    { kind: "features", title: "Export a chat", rowTitle: "Export a chat",
      keywords: "save download conversation transcript markdown md html json file backup print" },
    { kind: "features", title: "Instruction presets", rowTitle: "Instruction presets",
      keywords: "custom instructions for claude preferences personal prompt profile style switch saved texts" },
    { kind: "features", title: "Frosted message input", rowTitle: "Frosted message input",
      keywords: "composer chat bar blur glass translucent footer strip" },
    { kind: "features", title: "Frost only the input field", rowTitle: "Frost only the input field",
      keywords: "composer chat bar blur glass translucent footer strip reply" },
    { kind: "features", title: "GitHub alert callouts", rowTitle: "GitHub alert callouts",
      keywords: "markdown alert note tip warning caution callout blockquote github admonition" },
    { kind: "features", title: "Alert icons", rowTitle: "Alert icons",
      keywords: "markdown alert callout icon glyph label" },
    // Community - Code
    { kind: "features", title: "Sessions in the sidebar", rowTitle: "Sessions in the sidebar",
      keywords: "sessions archived archive list view all history sidebar nav chat recents" },
    { kind: "features", title: "System info in the side panel", rowTitle: "System info in the side panel",
      keywords: "system cpu memory ram disk storage space usage load temperature swap monitor side panel rail" },
    { kind: "features", title: "Temperature unit", rowTitle: "Temperature unit",
      keywords: "temperature unit fahrenheit celsius degrees cpu system info" },
    { kind: "features", title: "Model favorites", rowTitle: "Model favorites",
      keywords: "model favorites favourites quick switch picker opus sonnet haiku fable effort floating" },
    { kind: "features", title: "Files quick open", rowTitle: "Files quick open",
      keywords: "ctrl+p vs code quick-open arrow keys enter file tab spaces split query files panel filter composer @ file picker index" },
    { kind: "features", title: "Load large sessions in full", rowTitle: "Load large sessions in full",
      keywords: "transcript limits too large 50 mib 32 mib 256 mib 192 mib subagents browser screenshots memory" },
    { kind: "features", title: "Code session instructions", rowTitle: "Code session instructions",
      keywords: "system prompt append custom instructions claude code session persona rules" },
    { kind: "features", title: "Native dialog with 'Allow always' for starting other sessions",
      rowTitle: "Native dialog with 'Allow always' for starting other sessions",
      keywords: "session start native dialog asking project displayed local destination permission mode preset cloud" },
    { kind: "features", title: "Jira issue tracker", rowTitle: "Jira issue tracker",
      keywords: "jira atlassian ticket issue jql transition status board agent api token keyring sidebar ctrl+shift+j" },
    { kind: "features", title: "Trusted Auto-fix PR authors", rowTitle: "Trusted Auto-fix PR authors",
      keywords: "pull request github pr auto-fix author binding discovery branch authentication" },
    { kind: "features", title: "Auto-fix notices: ready to merge, comments after merge",
      rowTitle: "Auto-fix notices: ready to merge, comments after merge",
      keywords: "pull request github pr checks green reviews done conflicts auto-merge notifications" },
    { kind: "features", title: "Auto-archive delay after a PR merges or closes",
      rowTitle: "Auto-archive delay after a PR merges or closes",
      keywords: "pull request github pr grace period sweep archive inactivity" },
    // Community - App and window
    { kind: "features", title: "Hide window controls", rowTitle: "Hide window controls",
      keywords: "frameless 4px border xfwm4 xfce i3 awesome overlay shadow alt+f4 integrated titlebar window" },
    { kind: "features", title: "Native titlebar", rowTitle: "Native titlebar",
      keywords: "integrated titlebar xfwm4 xfce i3 awesome 4px border frameless window manager right-click menu" },
    { kind: "features", title: "Transparent window", rowTitle: "Transparent window",
      keywords: "hyprland kwin blur compositor x11 opacity transparency backdrop glass" },
    { kind: "features", title: "Always use the white tray icon", rowTitle: "Always use the white tray icon",
      keywords: "tray glyph dark light panel color scheme black icon gnome system tray" },
    { kind: "features", title: "Theme picker", rowTitle: "Theme picker",
      keywords: "ctrl+shift+t shortcut hotkey gallery card palette quick switcher" },
    { kind: "features", title: "Custom shortcuts", rowTitle: "Custom shortcuts",
      keywords: "hotkey keybind voice mode speech tts read aloud dictate shortcut jump own message export chat" },
    { kind: "features", title: "Developer tools", rowTitle: "Developer tools",
      keywords: "chromium devtools ctrl+alt+i toggle dev tools developer_settings.json inspect" },
    // Community - Models and 3P
    { kind: "features", title: "Custom models", rowTitle: "Custom models",
      keywords: "endpoint subscription routing deepseek openrouter gateway model picker" },
    { kind: "features", title: "Allow non-Anthropic models", rowTitle: "Allow non-Anthropic models",
      keywords: "gpt-oss model ids filter gateway claude-3p default model fallback" },
    // Community - Computer Use
    { kind: "features", title: "Escape stops Computer Use", rowTitle: "Escape stops Computer Use",
      keywords: "escape esc abort stop cancel computer use hotkey" },
    // Cowork (Linux)
    { kind: "cowork", title: "Cloud tasks can use this computer", rowTitle: "Cloud tasks can use this computer",
      keywords: "device key tpm dispatch cloud cowork permission set up screen mouse keyboard" },
    { kind: "cowork", title: "Tasks can run in a VM on this computer", rowTitle: "Tasks can run in a VM on this computer",
      keywords: "kvm /dev/kvm vsock /dev/vhost-vsock qemu ovmf virtiofsd local cowork vm set up" },
    { kind: "cowork", title: "Manual setup and details", section: "manual",
      keywords: "tpm kvm udev rule disable undo packages nixos appimage diagnose sudo command" },
    // Computer Use
    { kind: "cu", title: "This desktop", section: "status",
      keywords: "desktop screen sharing screenshots portal kwin wlroots x11 wayland" },
    { kind: "cu", title: "Computer Use in Code sessions", rowTitle: "Computer Use in Code sessions",
      keywords: "code tab code session not available here right now organization may have turned it off refused rollout growthbook flag 2461748452 3676943315" },
    { kind: "cu", title: "Ask before Computer Use controls an app", rowTitle: "Ask before Computer Use controls an app",
      keywords: "permission prompt approve app computer use" },
    { kind: "cu", title: "Computer Use on a background display", rowTitle: "Computer Use on a background display",
      keywords: "xvfb xephyr headless sway second display background experimental" },
    { kind: "cu", title: "Use wlroots-bridge on other Wayland compositors", rowTitle: "Use wlroots-bridge on other Wayland compositors",
      keywords: "labwc owlbox river wayfire wlroots bridge wayland compositor xwayland fallback" },
    { kind: "cu", title: "Computer Use: read app controls (accessibility)", rowTitle: "Computer Use: read app controls (accessibility)",
      keywords: "at-spi a11y accessibility tree screen reader controls" },
    { kind: "cu", title: "Show the glow while Claude uses the computer", rowTitle: "Show the glow while Claude uses the computer",
      keywords: "orange glow rim border overlay computer use" },
    { kind: "cu", title: "Drawn cursor in the glow", rowTitle: "Drawn cursor in the glow",
      keywords: "arrow cursor animation glide growthbook flag computer use" },
    // Models
    { kind: "models", title: "Web search model", rowTitle: "Web search model",
      keywords: "websearch search tool custom models" },
    { kind: "models", title: "Small / fast model", rowTitle: "Small / fast model",
      keywords: "haiku webfetch classifier subscription" },
    { kind: "models", title: "Default sub-agent model", rowTitle: "Default sub-agent model",
      keywords: "subagent workflow plan explore general-purpose" },
    { kind: "models", title: "Tell Claude about custom models", rowTitle: "Tell Claude about custom models",
      keywords: "announce system prompt claude.md" },
    { kind: "models", title: "Prefer Remote Control in new sessions", rowTitle: "Prefer Remote Control in new sessions",
      keywords: "phone mobile remote control custom models" },
    // Themes
    { kind: "themes", title: "Overlay", rowTitle: "Overlay",
      keywords: "matugen pywal wallust wallpaper generated theme merge overlay" },
    { kind: "themes", title: "Claude default", section: "stock",
      keywords: "stock none original anthropic reset no theme default look" },
    { kind: "themes", title: "Animated backdrop", rowTitle: "Animated backdrop",
      keywords: "animated svg backdrop scene frosted glass wallpaper" },
    // Deployment
    { kind: "deploy", title: "Deployment mode (1P / 3P)", section: "mode",
      keywords: "personal claude.ai third-party inference bedrock vertex foundry gateway switch" }
  ];

  var searchState = null;

  function activeNavKinds() {
    var map = {};
    for (var i = 0; i < NAV_ITEMS.length; i++) map[NAV_ITEMS[i].kind] = NAV_ITEMS[i];
    return map;
  }

  function isSettingsSearchInput(node) {
    if (!node || node.nodeType !== 1 || node.tagName !== "INPUT") return false;
    if (node.closest && node.closest(".cdbx-panel")) return false;
    if (node.hasAttribute("data-settings-search")) return true;
    var nav = node.closest ? node.closest("nav") : null;
    if (!nav) return false;
    if (node.getAttribute("role") === "combobox") return true;
    var t = (node.type || "").toLowerCase();
    return t === "search" || t === "text";
  }

  function loadDynamicSearchItems(st, onUpdate) {
    if (st.dynamicStarted) return;
    st.dynamicStarted = true;
    var kinds = activeNavKinds();

    function pushBatch(items) {
      if (!items || !items.length || searchState !== st) return;
      for (var i = 0; i < items.length; i++) st.dynamicItems.push(items[i]);
      onUpdate();
    }

    if (kinds.themes && typeof api.themesList === "function") {
      api.themesList().then(function (res) {
        if (failed(res) || !Array.isArray(res.entries)) return;
        pushBatch(res.entries.map(function (e) {
          var title = e.displayName || e.name || "";
          return {
            kind: "themes",
            title: title,
            keywords: [e.name, e.category, e.backdrop, e.blurb, e.category === "linux" ? "linux distro" : ""].filter(Boolean).join(" "),
            tier: 6,
            target: { filter: title }
          };
        }));
      }, function () {});
    }

    if (kinds.shortcuts && typeof api.customShortcutsRead === "function") {
      api.customShortcutsRead().then(function (res) {
        if (failed(res) || !Array.isArray(res.actions)) return;
        pushBatch(res.actions.map(function (a) {
          return {
            kind: "shortcuts",
            title: a.title || a.id,
            keywords: [a.description, a.accelerator, a.slug, "shortcut hotkey"].filter(Boolean).join(" "),
            tier: 6,
            target: { actionId: a.id }
          };
        }).concat(((res.holdKeys && res.holdKeys.rows) || []).map(function (r) {
          return {
            kind: "shortcuts",
            title: "Quick write key: " + r.title,
            keywords: [r.note, r.key, "hold key dictate anywhere shortcut hotkey right ctrl f8"].filter(Boolean).join(" "),
            tier: 6,
            target: { actionId: "hold-" + r.id }
          };
        })));
      }, function () {});
    }

    if (kinds.models && typeof api.customModelsConfig === "function") {
      api.customModelsConfig().then(function (res) {
        if (failed(res) || !Array.isArray(res.providers)) return;
        var out = [];
        res.providers.forEach(function (p) {
          if (!p) return;
          if (p.id || p.name) {
            out.push({
              kind: "models",
              title: p.name || p.id,
              keywords: [p.id, p.baseUrl, "custom model provider"].filter(Boolean).join(" "),
              tier: 6,
              target: { rowTitle: p.name || p.id }
            });
          }
          if (Array.isArray(p.models)) {
            p.models.forEach(function (m) {
              if (!m) return;
              var label = m.name || m.id || "";
              if (!label) return;
              out.push({
                kind: "models",
                title: label,
                keywords: [m.id, m.alias, p.name, p.id, "custom model"].filter(Boolean).join(" "),
                tier: 6,
                target: { rowTitle: label }
              });
            });
          }
        });
        pushBatch(out);
      }, function () {});
    }

    if (kinds.deploy && typeof api.deployRead === "function") {
      api.deployRead().then(function (res) {
        if (failed(res) || !Array.isArray(res.keys)) return;
        pushBatch(res.keys.map(function (k) {
          var label = k.label || k.key;
          return {
            kind: "deploy",
            title: label,
            keywords: [k.key, k.note, k.group, "deployment 3p managed"].filter(Boolean).join(" "),
            tier: 6,
            target: { filter: k.key }
          };
        }));
      }, function () {});
    }

    if (kinds.flags && typeof api.flagsCatalog === "function") {
      api.flagsCatalog().then(function (res) {
        if (failed(res) || !Array.isArray(res.entries)) return;
        pushBatch(res.entries.map(function (f) {
          return {
            kind: "flags",
            title: f.id,
            keywords: f.note || "",
            tier: 8,
            minLen: 2,
            target: { filter: f.id }
          };
        }));
      }, function () {});
    }
  }

  function matchScore(title, keywords, tokens, baseTier) {
    var tl = (title || "").toLowerCase();
    var kl = (keywords || "").toLowerCase();
    var all = tl + " " + kl;
    for (var i = 0; i < tokens.length; i++) {
      if (all.indexOf(tokens[i]) < 0) return -1;
    }
    var full = tokens.join(" ");
    if (tl === full) return baseTier;
    if (tl.indexOf(full) === 0) return baseTier + 0.1;
    var allInTitle = true;
    for (var j = 0; j < tokens.length; j++) {
      if (tl.indexOf(tokens[j]) < 0) { allInTitle = false; break; }
    }
    if (allInTitle) return baseTier + 0.5;
    return baseTier + 1.5;
  }

  function searchExtraSettings(st, rawQuery) {
    var q = (rawQuery || "").trim().toLowerCase();
    if (!q) return [];
    var tokens = q.split(/\s+/).filter(Boolean);
    if (!tokens.length) return [];

    var kinds = activeNavKinds();
    var buckets = {};
    function bucketFor(kind) {
      if (!buckets[kind]) {
        var nav = kinds[kind];
        var meta = EXTRA_SEARCH_SECTIONS[kind] || { title: nav ? nav.label : kind, keywords: "" };
        buckets[kind] = {
          kind: kind,
          sectionTitle: meta.title,
          icon: nav ? nav.icon : ICON_FEATURES,
          sectionScore: 999,
          nameMatched: false,
          children: [],
          seen: {}
        };
      }
      return buckets[kind];
    }

    // 1. Sections (NAV_ITEMS)
    for (var i = 0; i < NAV_ITEMS.length; i++) {
      var nav = NAV_ITEMS[i];
      var meta = EXTRA_SEARCH_SECTIONS[nav.kind] || { title: nav.label, keywords: "" };
      var s = matchScore(meta.title + " " + nav.label, meta.keywords, tokens, 0);
      if (s >= 0) {
        var b = bucketFor(nav.kind);
        b.sectionScore = Math.min(b.sectionScore, s);
        b.nameMatched = s < 1;
      }
    }

    // 2. Static settings + dynamic items
    var pool = [];
    for (var j = 0; j < EXTRA_SEARCH_STATIC.length; j++) {
      var item = EXTRA_SEARCH_STATIC[j];
      if (!kinds[item.kind]) continue;
      pool.push({
        kind: item.kind,
        title: item.title,
        keywords: item.keywords || "",
        tier: 2,
        minLen: 1,
        target: item.section ? { section: item.section } : item.rowTitle ? { rowTitle: item.rowTitle } : null
      });
    }
    for (var d = 0; d < st.dynamicItems.length; d++) {
      var di = st.dynamicItems[d];
      if (kinds[di.kind]) pool.push(di);
    }

    for (var p = 0; p < pool.length; p++) {
      var entry = pool[p];
      if (entry.minLen && q.length < entry.minLen) continue;
      var sc = matchScore(entry.title, entry.keywords, tokens, entry.tier);
      if (sc < 0) continue;
      var bk = bucketFor(entry.kind);
      var dedup = entry.title.toLowerCase();
      if (bk.seen[dedup]) continue;
      bk.seen[dedup] = 1;
      bk.children.push({ title: entry.title, score: sc, target: entry.target || null });
      if (sc < bk.sectionScore) bk.sectionScore = sc;
    }

    var groups = Object.keys(buckets).map(function (k) { return buckets[k]; });
    groups.sort(function (a, b) { return a.sectionScore - b.sectionScore; });

    var rows = [];
    var MAX_CHILDREN = 3;
    for (var g = 0; g < groups.length; g++) {
      var grp = groups[g];
      grp.children.sort(function (a, b) { return a.score - b.score; });

      if (!grp.nameMatched && grp.children.length === 1) {
        var only = grp.children[0];
        rows.push({
          type: "hit",
          kind: grp.kind,
          icon: grp.icon,
          title: grp.sectionTitle,
          via: only.title,
          target: only.target
        });
        continue;
      }

      rows.push({
        type: "hit",
        kind: grp.kind,
        icon: grp.icon,
        title: grp.sectionTitle,
        via: "",
        target: null
      });

      var limit = st.expandedKinds[grp.kind] ? grp.children.length : MAX_CHILDREN;
      var showN = Math.min(grp.children.length, limit);
      for (var c = 0; c < showN; c++) {
        rows.push({
          type: "child",
          kind: grp.kind,
          title: grp.children[c].title,
          target: grp.children[c].target
        });
      }
      var rest = grp.children.length - showN;
      if (rest > 0) {
        rows.push({
          type: "more",
          kind: grp.kind,
          count: rest,
          title: "+" + rest + " more"
        });
      }
    }
    return rows;
  }

  function appendHighlighted(node, text, query) {
    var str = String(text || "");
    var q = (query || "").trim().toLowerCase();
    if (!q) { node.textContent = str; return; }
    var tokens = q.split(/\s+/).filter(Boolean);
    var lower = str.toLowerCase();
    var ranges = [];
    for (var t = 0; t < tokens.length; t++) {
      var tok = tokens[t];
      var pos = 0;
      while ((pos = lower.indexOf(tok, pos)) >= 0) {
        ranges.push([pos, pos + tok.length]);
        pos += tok.length;
      }
    }
    if (!ranges.length) { node.textContent = str; return; }
    ranges.sort(function (a, b) { return a[0] - b[0]; });
    var merged = [ranges[0]];
    for (var r = 1; r < ranges.length; r++) {
      var last = merged[merged.length - 1];
      if (ranges[r][0] <= last[1]) last[1] = Math.max(last[1], ranges[r][1]);
      else merged.push(ranges[r]);
    }
    var cur = 0;
    for (var m = 0; m < merged.length; m++) {
      if (merged[m][0] > cur) node.appendChild(document.createTextNode(str.slice(cur, merged[m][0])));
      node.appendChild(el("mark", "cdbx-sr-mark", str.slice(merged[m][0], merged[m][1])));
      cur = merged[m][1];
    }
    if (cur < str.length) node.appendChild(document.createTextNode(str.slice(cur)));
  }

  function findSearchPopupBox(st, input) {
    var ac = input && input.getAttribute("aria-controls");
    if (ac) {
      st.controlsId = ac;
      var byAc = document.getElementById(ac);
      if (byAc && byAc.isConnected) return byAc;
    }
    if (st.controlsId) {
      var cached = document.getElementById(st.controlsId);
      if (cached && cached.isConnected) return cached;
    }
    // Upstream's SettingsNavSearch renders `<p role="status" class="sr-only">`
    // immediately followed by `<div id="..." tabindex="-1">` inside the popover.
    var candidates = document.querySelectorAll('p[role="status"] + div[tabindex="-1"][id]');
    if (!candidates.length) return null;
    var inRect = null;
    try {
      var r = input.getBoundingClientRect();
      if (r.width > 0 || r.height > 0) inRect = r;
    } catch (e) {}
    var best = null;
    var bestDist = Infinity;
    for (var i = 0; i < candidates.length; i++) {
      var cand = candidates[i];
      if (cand.closest && cand.closest(".cdbx-panel")) continue;
      if (!inRect) { best = cand; break; }
      try {
        var cr = cand.getBoundingClientRect();
        if (cr.width === 0 && cr.height === 0) continue;
        var dist = Math.abs(cr.left - inRect.left) + Math.abs(cr.top - inRect.bottom);
        if (dist < bestDist) { bestDist = dist; best = cand; }
      } catch (e2) {}
    }
    if (best) st.controlsId = best.id;
    return best;
  }

  function restoreHiddenEmpty(box) {
    if (!box) return;
    var hidden = box.querySelectorAll('[data-cdbx-sr-hidden="1"]');
    for (var i = 0; i < hidden.length; i++) {
      hidden[i].style.display = hidden[i].getAttribute("data-cdbx-sr-prevdisp") || "";
      hidden[i].removeAttribute("data-cdbx-sr-hidden");
      hidden[i].removeAttribute("data-cdbx-sr-prevdisp");
    }
  }

  function upstreamOptionsIn(box) {
    if (!box) return [];
    var all = box.querySelectorAll('[role="option"]');
    var out = [];
    for (var i = 0; i < all.length; i++) {
      if (!all[i].closest || !all[i].closest(".cdbx-sr-wrap")) out.push(all[i]);
    }
    return out;
  }

  function clearSearchInput(input) {
    if (!input) return;
    try {
      var desc = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");
      if (desc && typeof desc.set === "function") desc.set.call(input, "");
      else input.value = "";
      input.dispatchEvent(new Event("input", { bubbles: true }));
    } catch (e) {
      input.value = "";
    }
    try { input.blur(); } catch (e2) {}
  }

  function detachSettingsSearch() {
    var st = searchState;
    searchState = null;
    if (!st) return;
    if (st.timer) { clearTimeout(st.timer); st.timer = 0; }
    if (st.popupObserver) { st.popupObserver.disconnect(); st.popupObserver = null; }
    if (st.bodyObserver) { st.bodyObserver.disconnect(); st.bodyObserver = null; }
    if (st.popupBox && st.popupBox.isConnected) {
      restoreHiddenEmpty(st.popupBox);
      var old = st.popupBox.querySelector(".cdbx-sr-wrap");
      if (old) old.remove();
    }
    if (st.dialog && st.onInput) {
      st.dialog.removeEventListener("input", st.onInput, true);
      st.dialog.removeEventListener("keydown", st.onKeyDown, true);
      st.dialog.removeEventListener("focusin", st.onFocusIn, true);
    }
  }

  function attachSettingsSearch(dialog) {
    detachSettingsSearch();
    var st = {
      dialog: dialog,
      input: null,
      controlsId: "",
      popupBox: null,
      popupObserver: null,
      bodyObserver: null,
      dynamicStarted: false,
      dynamicItems: [],
      expandedKinds: {},
      lastQuery: "",
      activeIdx: -1,
      mutating: false,
      timer: 0
    };
    searchState = st;

    function setActiveExtra(idx) {
      st.activeIdx = idx;
      if (!st.popupBox) return;
      var wrap = st.popupBox.querySelector(".cdbx-sr-wrap");
      if (!wrap) return;
      var opts = wrap.querySelectorAll(".cdbx-sr-opt");
      for (var i = 0; i < opts.length; i++) {
        var on = i === idx;
        if (on) {
          opts[i].setAttribute("data-highlighted", "");
          opts[i].setAttribute("aria-selected", "true");
          try { opts[i].scrollIntoView({ block: "nearest" }); } catch (e) {}
        } else {
          opts[i].removeAttribute("data-highlighted");
          opts[i].setAttribute("aria-selected", "false");
        }
      }
    }

    function activateExtraRow(row) {
      if (row.type === "more") {
        st.expandedKinds[row.kind] = true;
        syncNow();
        if (st.input) {
          try { st.input.focus({ preventScroll: true }); } catch (e) {}
        }
        return;
      }
      var input = st.input;
      st.activeIdx = -1;
      st.expandedKinds = {};
      if (st.popupBox) {
        restoreHiddenEmpty(st.popupBox);
        var old = st.popupBox.querySelector(".cdbx-sr-wrap");
        if (old) old.remove();
      }
      clearSearchInput(input);
      if (!mounted || !mounted.items) return;
      for (var i = 0; i < mounted.items.length; i++) {
        if (mounted.items[i].kind === row.kind) {
          show(row.kind, mounted.items[i], row.target || null);
          return;
        }
      }
    }

    function bindPopupBox(box) {
      if (st.popupBox === box) return;
      if (st.popupObserver) { st.popupObserver.disconnect(); st.popupObserver = null; }
      st.popupBox = box;
      if (!box) return;
      if (!box.hasAttribute("data-cdbx-sr-bound")) {
        box.setAttribute("data-cdbx-sr-bound", "1");
        // Clicking an upstream search result while an Extra panel is open must
        // hand the content pane back to upstream.
        box.addEventListener("click", function (ev) {
          var opt = ev.target && ev.target.closest ? ev.target.closest('[role="option"]') : null;
          if (!opt || opt.closest(".cdbx-sr-wrap")) return;
          restoreUpstream();
        }, true);
        box.addEventListener("mousemove", function (ev) {
          var opt = ev.target && ev.target.closest ? ev.target.closest('[role="option"]') : null;
          if (opt && !opt.closest(".cdbx-sr-wrap") && st.activeIdx >= 0) {
            setActiveExtra(-1);
          }
        }, true);
      }
      st.popupObserver = new MutationObserver(function (records) {
        if (st.mutating || searchState !== st) return;
        for (var i = 0; i < records.length; i++) {
          var tgt = records[i].target;
          if (tgt && tgt.closest && tgt.closest(".cdbx-sr-wrap")) continue;
          scheduleSync();
          return;
        }
      });
      st.popupObserver.observe(box, { childList: true });
    }

    function syncNow() {
      if (searchState !== st) return;
      var input = st.input;
      if (!input || !input.isConnected) return;
      var raw = input.value || "";
      var q = raw.trim();
      if (!q) {
        st.lastQuery = "";
        st.activeIdx = -1;
        st.expandedKinds = {};
        if (st.bodyObserver) { st.bodyObserver.disconnect(); st.bodyObserver = null; }
        if (st.popupBox && st.popupBox.isConnected) {
          st.mutating = true;
          try {
            restoreHiddenEmpty(st.popupBox);
            var w0 = st.popupBox.querySelector(".cdbx-sr-wrap");
            if (w0) w0.remove();
          } finally { st.mutating = false; }
        }
        return;
      }

      if (q !== st.lastQuery) {
        st.lastQuery = q;
        st.activeIdx = -1;
        st.expandedKinds = {};
      }

      loadDynamicSearchItems(st, scheduleSync);

      var box = findSearchPopupBox(st, input);
      if (!box) {
        // The Base UI popover portal may mount on the next tick. Watch body
        // briefly until it appears.
        if (!st.bodyObserver) {
          st.bodyObserver = new MutationObserver(function () {
            if (searchState !== st) return;
            var found = findSearchPopupBox(st, st.input);
            if (found) {
              st.bodyObserver.disconnect();
              st.bodyObserver = null;
              syncNow();
            }
          });
          st.bodyObserver.observe(document.body, { childList: true, subtree: true });
        }
        return;
      }
      if (st.bodyObserver) { st.bodyObserver.disconnect(); st.bodyObserver = null; }
      bindPopupBox(box);

      var rows = searchExtraSettings(st, q);
      var upOpts = upstreamOptionsIn(box);
      var solo = upOpts.length === 0;

      st.mutating = true;
      try {
        var existing = box.querySelector(".cdbx-sr-wrap");
        if (!rows.length) {
          if (existing) existing.remove();
          restoreHiddenEmpty(box);
          return;
        }

        // Hide upstream's empty-state placeholder (never remove React's node).
        if (solo) {
          for (var c = 0; c < box.children.length; c++) {
            var kid = box.children[c];
            if (kid.classList.contains("cdbx-sr-wrap")) continue;
            if (!kid.hasAttribute("data-cdbx-sr-hidden")) {
              kid.setAttribute("data-cdbx-sr-hidden", "1");
              kid.setAttribute("data-cdbx-sr-prevdisp", kid.style.display || "");
              kid.style.display = "none";
            }
          }
        } else {
          restoreHiddenEmpty(box);
        }

        var wrap = existing || el("div", "cdbx-sr-wrap");
        wrap.className = "cdbx-sr-wrap" + (solo ? " cdbx-sr-solo" : "");
        clear(wrap);

        var hdr = el("div", "cdbx-sr-hdr");
        hdr.appendChild(el("span", "cdbx-navgroup", "Extra"));
        wrap.appendChild(hdr);

        rows.forEach(function (row, idx) {
          var btn = el("button", "cdbx-sr-opt" +
            (row.type === "child" ? " cdbx-sr-child" : row.type === "more" ? " cdbx-sr-more" : ""));
          btn.type = "button";
          btn.setAttribute("role", "option");
          btn.setAttribute("tabindex", "-1");
          btn.setAttribute("aria-selected", "false");
          btn.setAttribute("data-cdbx-sr-kind", row.kind);

          if (row.type === "hit") {
            var ic = el("span", "cdbx-sr-icon");
            ic.setAttribute("aria-hidden", "true");
            ic.appendChild(iconSvg(row.icon || ICON_FEATURES));
            btn.appendChild(ic);
            var body = el("span", "cdbx-sr-body");
            var ttl = el("span", "cdbx-sr-title");
            appendHighlighted(ttl, row.title, q);
            body.appendChild(ttl);
            if (row.via) {
              var via = el("span", "cdbx-sr-via");
              appendHighlighted(via, row.via, q);
              body.appendChild(via);
            }
            btn.appendChild(body);
          } else if (row.type === "child") {
            var cBody = el("span", "cdbx-sr-title");
            appendHighlighted(cBody, row.title, q);
            btn.appendChild(cBody);
          } else {
            btn.textContent = row.title;
          }

          btn.addEventListener("mousedown", function (ev) { ev.preventDefault(); });
          btn.addEventListener("mousemove", function () { setActiveExtra(idx); });
          btn.addEventListener("click", function (ev) {
            ev.preventDefault();
            ev.stopPropagation();
            activateExtraRow(row);
          });
          wrap.appendChild(btn);
        });

        if (wrap.parentElement !== box || box.lastElementChild !== wrap) {
          box.appendChild(wrap);
        }

        if (solo && rows.length > 0 && st.activeIdx < 0) {
          setActiveExtra(0);
        } else if (st.activeIdx >= rows.length) {
          setActiveExtra(solo ? 0 : -1);
        } else if (st.activeIdx >= 0) {
          setActiveExtra(st.activeIdx);
        }
      } finally {
        st.mutating = false;
      }
    }

    function scheduleSync() {
      if (searchState !== st || st.timer) return;
      st.timer = setTimeout(function () {
        st.timer = 0;
        syncNow();
      }, 0);
    }

    st.onFocusIn = function (ev) {
      if (!isSettingsSearchInput(ev.target)) return;
      st.input = ev.target;
      if ((ev.target.value || "").trim()) scheduleSync();
    };

    st.onInput = function (ev) {
      if (!isSettingsSearchInput(ev.target)) return;
      st.input = ev.target;
      scheduleSync();
    };

    st.onKeyDown = function (ev) {
      if (!isSettingsSearchInput(ev.target)) return;
      st.input = ev.target;
      var q = (ev.target.value || "").trim();
      if (!q || !st.popupBox || !st.popupBox.isConnected) return;
      var wrap = st.popupBox.querySelector(".cdbx-sr-wrap");
      if (!wrap) return;
      var exOpts = wrap.querySelectorAll(".cdbx-sr-opt");
      if (!exOpts.length) return;
      var upOpts = upstreamOptionsIn(st.popupBox);

      if (ev.key === "Escape") {
        st.activeIdx = -1;
        return;
      }

      if (upOpts.length === 0) {
        if (ev.key === "ArrowDown") {
          ev.preventDefault();
          ev.stopImmediatePropagation();
          setActiveExtra((st.activeIdx + 1) % exOpts.length);
        } else if (ev.key === "ArrowUp") {
          ev.preventDefault();
          ev.stopImmediatePropagation();
          setActiveExtra((st.activeIdx - 1 + exOpts.length) % exOpts.length);
        } else if (ev.key === "Enter" && !ev.repeat) {
          var target = exOpts[st.activeIdx >= 0 ? st.activeIdx : 0];
          if (target) {
            ev.preventDefault();
            ev.stopImmediatePropagation();
            target.click();
          }
        }
        return;
      }

      // Both upstream and Extra options exist: step seamlessly from the end of
      // upstream's list into Extra, and back.
      var upIdx = -1;
      for (var i = 0; i < upOpts.length; i++) {
        if (upOpts[i].hasAttribute("data-highlighted")) { upIdx = i; break; }
      }
      if (st.activeIdx < 0) {
        if (ev.key === "ArrowDown" && upIdx === upOpts.length - 1) {
          ev.preventDefault();
          ev.stopImmediatePropagation();
          setActiveExtra(0);
        } else if (ev.key === "ArrowUp" && upIdx <= 0) {
          ev.preventDefault();
          ev.stopImmediatePropagation();
          setActiveExtra(exOpts.length - 1);
        }
      } else {
        if (ev.key === "ArrowDown") {
          if (st.activeIdx < exOpts.length - 1) {
            ev.preventDefault();
            ev.stopImmediatePropagation();
            setActiveExtra(st.activeIdx + 1);
          } else {
            // Let upstream's ArrowDown wrap back to upstream index 0.
            setActiveExtra(-1);
          }
        } else if (ev.key === "ArrowUp") {
          ev.preventDefault();
          ev.stopImmediatePropagation();
          if (st.activeIdx > 0) setActiveExtra(st.activeIdx - 1);
          else setActiveExtra(-1);
        } else if (ev.key === "Enter" && !ev.repeat) {
          var exBtn = exOpts[st.activeIdx];
          if (exBtn) {
            ev.preventDefault();
            ev.stopImmediatePropagation();
            exBtn.click();
          }
        }
      }
    };

    dialog.addEventListener("focusin", st.onFocusIn, true);
    dialog.addEventListener("input", st.onInput, true);
    dialog.addEventListener("keydown", st.onKeyDown, true);
  }

  function install(dialog) {
    var found = findNav(dialog);
    if (!found.ok) {
      // Silent for dialogs that were never the settings modal (confirmations,
      // share sheets); one line only when it did look like settings.
      if (found.leaves > 0) {
        diag("no-nav", "[ExtraSettings] a dialog with " + found.leaves +
          " settings-like nav labels appeared but only " + (found.rows || 0) +
          " of them resolved to a nav row, so no container could be identified - " +
          "Extra not added; refit against baseline/SETTINGS_NAV_CAPTURE.md");
      }
      return false;
    }
    var container = found.container;

    // A previous mount may have left orphans behind if React recycled the
    // container without our items' listeners.
    var stale = dialog.querySelectorAll(".cdbx-group,.cdbx-item");
    for (var s = 0; s < stale.length; s++) stale[s].remove();

    var rowTag = majorTag(found.rows);
    var selected = findSelected(selectionRows(container, rowTag));
    var anchor = findAnchor(container);
    // The group's own list, so header and rows come from the SAME group; the
    // biggest list is the fallback when that group has none (the bare-link shape).
    var list = anchor && isList(anchor.header.nextElementSibling)
      ? anchor.header.nextElementSibling
      : found.primaryList;
    var template = pickTemplate(list, found.rows, selected && selected.node);
    if (!template) {
      diag("no-template", "[ExtraSettings] the settings nav offers no row to clone - Extra not added");
      return false;
    }
    shapeDiag(container, anchor, list, template, found.rows.length, found.via);

    // PRIMARY: two siblings before the anchor header, exactly as upstream lays
    // its own groups out. Both must live at the container's level or the pair
    // would end up split.
    var built = null;
    if (anchor && list &&
        anchor.header.parentElement === container && list.parentElement === container) {
      built = buildGroup(anchor, list, template);
      container.insertBefore(built.header, anchor.header);
      container.insertBefore(built.list, anchor.header);
    } else {
      diag("fabricated", "[ExtraSettings] no group header to insert next to (" +
        (anchor ? "its list is not a sibling of the header" :
          "neither a known group header text nor a group header shape in the nav") +
        ") - Extra appends its rows behind a divider instead");
      built = fabricateGroup(container, lastList(container), template);
    }

    var items = built.items;

    mounted = {
      dialog: dialog,
      container: container,
      rowTag: rowTag,
      rows: found.rows,
      header: built.header,
      list: built.list,
      items: items,
      panel: null,
      pane: null,
      paneDisplay: "",
      selection: null
    };

    for (var b = 0; b < items.length; b++) bindItem(items[b], items[b].kind);

    // Any click on an upstream nav row hands the pane and the selected look back.
    // Capture phase, so upstream's own handler still runs and renders into the
    // restored pane. The listener sits on the container - the level our header and
    // list live at - so rows of every group are covered.
    container.addEventListener("click", function (ev) {
      for (var i = 0; i < items.length; i++) {
        if (items[i].cell.contains(ev.target)) return;
      }
      restoreUpstream();
    }, true);

    attachSettingsSearch(dialog);
    diag("installed", "[ExtraSettings] Extra nav group added to the settings dialog (" +
      found.rows.length + " upstream nav rows, " +
      (built.fallback ? "appended behind a divider" :
        built.label === "#structure" ? "cloned from the group found by structure, not by label" :
          built.label === "#last-group" ? "cloned from the last group, found by structure" :
            "cloned from the \"" + built.label + "\" group") + ")");
    openPending();
    return true;
  }

  // --- deep link: window.__cdbExtraOpen(kind, section) -----------------------
  // Opens one of our panels (a NAV_ITEMS kind) and scrolls to one of its
  // sections: "themes" has "looks" | "stock", "cowork" has "cloud" | "local" (its two
  // outcome rows) | "manual", "cu" (Computer Use) has "status" |
  // "options"; anything else opens the page at the top. Used by the Cowork
  // header icon ("cowork") and the links between the two pages.
  // With the settings dialog mounted it opens at once;
  // otherwise it asks main to navigate this view to upstream's settings
  // (cdb-extra:open-settings, a fixed route) and leaves a pending entry the next
  // successful install() honours within PENDING_MS. No timers: the mount is
  // what finishes it.
  var PENDING_MS = 10000;
  var SECTIONS = {
    themes: { looks: true, stock: true },
    features: { chat: true, code: true, app: true, models: true, "computer-use": true },
    cowork: { cloud: true, local: true, manual: true },
    cu: { status: true, options: true },
    models: { status: true, providers: true, background: true },
    shortcuts: { switch: true, actions: true, hold: true, global: true },
    flags: { overrides: true },
    deploy: { mode: true, set: true }
  };
  function navItemOf(kind) {
    for (var i = 0; i < NAV_ITEMS.length; i++) if (NAV_ITEMS[i].kind === kind) return NAV_ITEMS[i];
    return null;
  }
  function manualPath(kind) {
    var it = navItemOf(kind);
    return "Open Settings -> Extra -> " + (it ? it.label : "Extra");
  }
  function openAt(kind, section) {
    if (!mounted) return false;
    var item = null;
    for (var i = 0; i < mounted.items.length; i++) {
      if (mounted.items[i].kind === kind) { item = mounted.items[i]; break; }
    }
    if (!item) return false;
    var ok = SECTIONS[kind] && SECTIONS[kind][section] === true;
    show(kind, item, ok ? { section: section } : undefined);
    return true;
  }
  function openPending() {
    var p = window.__cdbExtraPending;
    if (!p || typeof p !== "object") return;
    window.__cdbExtraPending = null;
    if (typeof p.at !== "number" || Date.now() - p.at > PENDING_MS || Date.now() < p.at) return;
    if (!openAt(p.kind, p.section)) toast(manualPath(p.kind), true);
  }
  window.__cdbExtraOpen = function (kind, section) {
    kind = String(kind || "");
    section = String(section || "");
    if (!navItemOf(kind)) return false;
    if (attached() && openAt(kind, section)) return true;
    if (!api || typeof api.extraOpenSettings !== "function") {
      toast(manualPath(kind), true);
      return false;
    }
    window.__cdbExtraPending = { kind: kind, section: section, at: Date.now() };
    Promise.resolve().then(function () { return api.extraOpenSettings(); }).then(function (r) {
      if (!failed(r)) return;
      window.__cdbExtraPending = null;
      diag("deeplink-failed", "[ExtraSettings] deep link: settings navigation failed: " + reason(r));
      toast(manualPath(kind), true);
    }, function (err) {
      window.__cdbExtraPending = null;
      diag("deeplink-failed", "[ExtraSettings] deep link: settings navigation failed: " + ((err && err.message) || String(err)));
      toast(manualPath(kind), true);
    });
    return true;
  };

  // Our rows are clones, so they carry no React handler: these are the only ones.
  // A cloned <button> activates on Enter and Space by itself; anything else needs
  // the key handler, and would fire twice if a button had one too.
  function bindItem(item, kind) {
    item.cell.addEventListener("click", function (ev) {
      ev.preventDefault();
      ev.stopPropagation();
      show(kind, item);
    });
    if (item.control.tagName === "BUTTON") return;
    item.control.addEventListener("keydown", function (ev) {
      if (ev.key !== "Enter" && ev.key !== " " && ev.key !== "Spacebar") return;
      ev.preventDefault();
      ev.stopPropagation();
      show(kind, item);
    });
  }

  // One line, once per page: the structure we anchored on, for the next refit.
  // Which anchors were found matters as much as their shape - "hdr=-" is the
  // signature of upstream having renamed or restructured its group headers.
  //
  // The anchor is named by its LABEL only when that label is one of ours; a
  // structurally found header is named by the tier that found it, because its
  // own text is the user's interface language and page text never goes in here.
  function shapeDiag(container, anchor, list, template, rowCount, via) {
    diag("shape", ("[ExtraSettings] nav shape rows=" + rowCount +
      " box=" + shapeOf(container, 1) +
      " hdr[" + (anchor ? anchor.label : "-") + "]=" + (anchor ? shapeOf(anchor.header, 1) : "-") +
      " list=" + (list ? shapeOf(list, 1) : "-") +
      " item=" + shapeOf(template, 3) +
      " icon=" + (template.querySelector(ICON_SEL) ? "box" :
        template.querySelector("svg") ? "svg" : "none") +
      " via=" + (via || "-")).slice(0, 300));
  }

  function attached() {
    return !!(mounted && mounted.header.isConnected && mounted.items[0].cell.isConnected &&
      (!mounted.list || mounted.list.isConnected));
  }

  function scan() {
    if (attached()) return;
    // Our nav items are gone but a previous mount may still be live: if the SPA
    // re-rendered the nav while our panel was open, hand the pane back before
    // forgetting about it, or it stays display:none with an orphan panel next to
    // it and the modal looks broken.
    if (mounted) {
      detachSettingsSearch();
      restoreUpstream();
      mounted = null;
    }
    var dialogs = document.querySelectorAll('[role="dialog"]');
    for (var i = 0; i < dialogs.length; i++) {
      if (install(dialogs[i])) return;
    }
  }

  // Never swallow a scan error silently - a broken scan is exactly the failure
  // that must show up in the log instead of a mysteriously missing nav item.
  function safeScan() {
    try {
      scan();
    } catch (e) {
      diag("scan-error", "[ExtraSettings] settings-dialog scan failed: " + ((e && e.message) || String(e)));
    }
  }

  // One persistent observer covers modal open/close and SPA route changes; a
  // real reload re-fires dom-ready and re-runs this script from scratch.
  var pending = null;
  var observer = new MutationObserver(function (records) {
    if (pending) return;
    // Element insertions only: chat streaming mutates text constantly and a
    // scan per keystroke would be wasteful.
    var relevant = false;
    for (var i = 0; i < records.length && !relevant; i++) {
      var added = records[i].addedNodes;
      for (var j = 0; j < added.length; j++) {
        if (added[j].nodeType === 1) { relevant = true; break; }
      }
    }
    if (!relevant) return;
    pending = setTimeout(function () { pending = null; safeScan(); }, 80);
  });
  observer.observe(document.body, { childList: true, subtree: true });
  safeScan();

  return "extra-settings: installed, watching for the settings dialog";
})();
