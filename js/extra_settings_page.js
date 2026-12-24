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
      if (a && a !== search && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return;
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
  function findPane(dialog, container, rows) {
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
    for (var i = 0; i < SEL_ATTRS.length; i++) {
      var v = node.getAttribute(SEL_ATTRS[i]);
      if (v && v !== "false" && v !== "inactive") return true;
    }
    return false;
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
    // longer, so the full name lives in a tooltip and in the panel's own h1.
    { kind: "features", label: "Community", icon: ICON_FEATURES, tooltip: "Community Features" },
    // Cowork and Computer Use are upstream's features, not community add-ons:
    // each gets its own entry, with its Linux status and (Computer Use) our
    // switches. Deep links and tests name the kinds. The Cowork label must never
    // be exactly upstream's own "Cowork" (NAV_LABELS), and it is not.
    { kind: "cowork", label: "Cowork (Linux)", icon: ICON_COWORK, tooltip: "Cowork on Linux" },
    { kind: "cu", label: "Computer Use", icon: ICON_CU, tooltip: "Computer Use on Linux" },
    { kind: "models", label: "Models", icon: ICON_MODELS, tooltip: "Custom models" },
    { kind: "shortcuts", label: "Custom Shortcuts", icon: ICON_SHORTCUTS },
    { kind: "flags", label: "Anthropic", icon: ICON_FLAGS, tooltip: "Anthropic Features" },
    { kind: "deploy", label: "Deployment", icon: ICON_DEPLOY }
  ];
  // On Windows (a downstream Windows build of this patch set) only custom
  // models is carried: the other panels drive Linux-only patches or Linux
  // paths (/etc/claude-desktop) that do not exist there. Cowork (Linux) and
  // Computer Use are among them: every cdb-cu-status / cdb-cubg / cdb-cu-ax /
  // cdb-cu-ask channel answers "Linux only" on win32, so both would hold nothing.
  var WINDOWS_NAV = { models: true };
  if (/^Win/.test((typeof navigator !== "undefined" && navigator.platform) || "")) {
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
        var v = row.getAttribute(SEL_ATTRS[a]);
        if (v && v !== "false" && v !== "inactive") attrs.push({ name: SEL_ATTRS[a], value: v });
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
    toastNode.textContent = message;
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

  function paintSurface(panel) {
    var node = panel;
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
    try { ink = getComputedStyle(panel).color; } catch (e2) {}
    if (surface) panel.style.setProperty("--cdbx-surface", surface);
    if (ink) panel.style.setProperty("--cdbx-ink", ink);
    // With no opaque ancestor to measure, the ink still says which side we are on.
    panel.style.colorScheme = isDark(surface || (ink && !isDark(ink) ? "rgb(0,0,0)" : "rgb(255,255,255)"))
      ? "dark" : "light";
  }

  // --- file links ----------------------------------------------------------
  // Every panel ends in the files it wrote, and those are clickable: the path
  // opens in the desktop's default handler, the folder button shows it in the
  // file manager. The page passes a LOCATION NAME, never a path - the main side
  // owns the mapping, so nothing here can ask the desktop to open something else.

  // Which of the two config files a path is, so the link opens the file the row
  // NAMES. Hardcoding the location name next to a path that is computed elsewhere
  // is how a link ends up pointing at the wrong file.
  function cfgLocation(path) {
    return /\.jsonc$/.test(path || "") ? "config-jsonc" : "config-json";
  }

  function pathRow(label, path, name) {
    var row = el("div", "cdbx-pathrow");
    if (label) row.appendChild(el("span", "cdbx-pathlbl", label));
    var link = el("button", "cdbx-pathlink", path);
    link.type = "button";
    link.title = "Open " + path;
    var folder = el("button", "cdbx-pathbtn", "folder");
    folder.type = "button";
    folder.title = "Show " + path + " in the file manager";

    function go(how, button) {
      if (!api || typeof api.reveal !== "function") {
        toast("This build's preload cannot open files - copy the path instead.", true);
        return;
      }
      button.disabled = true;
      api.reveal(name, how).then(function (res) {
        button.disabled = false;
        if (failed(res)) { toast("Could not open " + path + ": " + reason(res), true); return; }
        if (res.mode === "folder" && how !== "folder") {
          toast("That file does not exist yet - opened " + res.opened + " instead");
        }
      }, function (err) {
        button.disabled = false;
        toast("Could not open " + path + ": " + (err && err.message ? err.message : String(err)), true);
      });
    }

    link.addEventListener("click", function () { go("open", link); });
    folder.addEventListener("click", function () { go("folder", folder); });
    row.appendChild(link);
    row.appendChild(folder);
    return row;
  }

  function reason(result) {
    if (!result) return "no response from the main process";
    return result.error || "unknown error";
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

  // --- ONE TOGGLE ROW, EVERY COMMUNITY FEATURE -----------------------------
  // Every one of our own switches (Source control, Layout, Motion, Shortcuts)
  // is the same widget: a section heading, a titled row with a note and a state
  // line, a role="switch" button, a read call that fills it in, and a write call
  // that flips it and toasts. The only real differences are the strings, the two
  // bridge method names, and how a response maps to on/off. Those are the spec
  // below.
  //
  // ONE SPELLING FOR THE LOCK. Every main-side handler reports a hand-edited
  // .jsonc as `lockedByJsonc` - the page previously spoke of `locked` for one
  // row and `lockedByJsonc` for the other, for no reason beyond the order they
  // were written in.
  //
  // RESTART NOW. A row whose switch only takes effect after a restart passes
  // spec.restartOwed(on, res): true while the saved switch differs from what the
  // running app was started with. The row then carries a "Restart now" button
  // next to its switch, shown exactly while that is true - so every restart row
  // offers it in the same place, right where it was flipped, and a flip and a
  // flip back take it away again.
  //
  // Returns the two nodes it appended so the panel can filter over them, or
  // undefined when the row was skipped - callers must handle that.
  function renderToggleRow(panel, spec) {
    // The bridge half of these switches lives in the mainView preload. On a
    // partially updated install (older preload, newer page) skip the row instead
    // of throwing and taking the whole panel down with it.
    if (!api || typeof api[spec.read] !== "function" || typeof api[spec.write] !== "function") return;

    var head = el("div", "cdbx-sec-h");
    if (spec.section) head.appendChild(el("span", "cdbx-sec-t", spec.section));
    // spec.sharedSection: this row sits under the section header the row before
    // it already rendered, so it gets no header of its own (head stays detached).
    if (!spec.sharedSection) panel.appendChild(head);

    var host = el("div", "cdbx-list");
    var node = el("div", "cdbx-row");
    var main = el("div", "cdbx-row-main");
    var title = el("div", "cdbx-id", spec.title);
    // spec.badge: a pill after the title ("Experimental"), see experimentalBadge().
    if (spec.badge) title.appendChild(experimentalBadge(spec.badge));
    main.appendChild(title);
    var noteNode = el("div", "cdbx-note");
    setLinkedText(noteNode, spec.note, spec.links);
    main.appendChild(noteNode);
    var stateLine = el("div", "cdbx-state", "Loading...");
    main.appendChild(stateLine);
    node.appendChild(main);

    var aside = el("div", "cdbx-row-aside");
    node.appendChild(aside);
    var toggle = el("button", "cdbx-switch");
    toggle.type = "button";
    toggle.setAttribute("role", "switch");
    toggle.setAttribute("aria-checked", "false");
    toggle.setAttribute("aria-label", spec.ariaLabel);
    toggle.disabled = true;
    aside.appendChild(toggle);
    var restart = null;
    if (typeof spec.restartOwed === "function" && typeof api.appRelaunch === "function") {
      restart = restartButton();
      restart.classList.add("cdbx-hide");
      aside.insertBefore(restart, toggle);
    }

    host.appendChild(node);
    panel.appendChild(host);

    function isOn() { return toggle.getAttribute("aria-checked") === "true"; }
    function syncRestart(res) {
      if (restart) restart.classList.toggle("cdbx-hide", !spec.restartOwed(isOn(), res));
    }

    api[spec.read]().then(function (res) {
      // spec.hideIf(res): a read that says the feature does not exist on this
      // platform removes the row instead of showing it as unavailable.
      if (typeof spec.hideIf === "function" && spec.hideIf(res)) {
        head.remove();
        host.remove();
        // A grouped page (Community Features) hides a headline whose rows
        // are all gone: it marks the row and asks to be told (spec.onGone).
        spec.gone = true;
        host.style.display = "none";
        if (typeof spec.onGone === "function") spec.onGone();
        return;
      }
      if (failed(res)) {
        stateLine.textContent = "Unavailable: " + reason(res);
        return;
      }
      function describe() { return spec.describe(isOn(), res); }
      toggle.setAttribute("aria-checked", spec.isOn(res) ? "true" : "false");
      syncRestart(res);

      // A hand-edited .jsonc wins the startup merge, so the switch must not
      // pretend it can override it.
      // Truthy, not === true: some handlers answer null rather than false when
      // the .jsonc leaves the key alone.
      if (res.lockedByJsonc) {
        toggle.title = "Edit " + spec.lockFile + " to change this";
        // spec.lockedText(res): a row's own words for why it is locked.
        var own = typeof spec.lockedText === "function" ? spec.lockedText(res) : null;
        setLinkedText(stateLine, own || describe() + " - set in " + spec.lockFile, spec.links);
        return;
      }

      toggle.disabled = false;
      setLinkedText(stateLine, describe(), spec.links);
      toggle.addEventListener("click", function () {
        if (toggle.disabled) return;
        var next = !isOn();
        toggle.disabled = true;
        api[spec.write](spec.writeArg(next)).then(function (r) {
          toggle.disabled = false;
          // spec.settled(): after every write, refused and failed ones too, for
          // a row whose value something else on the page reports.
          if (typeof spec.settled === "function") spec.settled();
          if (failed(r)) { toast(spec.errorPrefix + reason(r), true); return; }
          toggle.setAttribute("aria-checked", next ? "true" : "false");
          setLinkedText(stateLine, describe(), spec.links);
          syncRestart(res);
          node.classList.add("cdbx-flash");
          setTimeout(function () { node.classList.remove("cdbx-flash"); }, 700);
          toast(spec.toast(next, r));
        }, function (err) {
          toggle.disabled = false;
          if (typeof spec.settled === "function") spec.settled();
          toast(spec.errorPrefix + (err && err.message ? err.message : String(err)), true);
        });
      });
    }, function (err) {
      stateLine.textContent = "Unavailable: " + (err && err.message ? err.message : String(err));
    });

    return { head: head, host: host, spec: spec };
  }

  // --- source control: the Code tab's diff view modes ----------------------
  // Ours, and it applies live, so it sits above the GrowthBook list and outside
  // the restart notice - exactly like the Motion row below. The switch is OFF by
  // default: the feature reshapes Anthropic's own diff panel, so it is opt-in and
  // this row is the way to ask for it.
  function renderDiffViewsRow(panel) {
    return renderToggleRow(panel, {
      title: "Diff view modes",
      note: "Adds a scope dropdown to the Code tab's diff panel: Working tree, Branch changes or Latest turn. Off leaves the panel as Anthropic ships it. Applies live.",
      keywords: "expand collapse all button branched from committed work latest turn scope",
      ariaLabel: "show the diff view modes dropdown and the expand/collapse-all button",
      read: "diffViewsRead",
      write: "diffViewsSet",
      lockFile: "claude-desktop-extra.jsonc",
      // Opt-in: only an explicit true is on, so a shape we do not understand
      // renders as off rather than claiming a feature that is not running.
      isOn: function (res) { return res.enabled === true; },
      describe: function (on) {
        return on ? "on - dropdown and expand/collapse-all in the diff panel" : "off - stock single view";
      },
      writeArg: function (next) { return next; },
      toast: function (next) {
        return next
          ? "Diff view modes on - the dropdown and expand/collapse-all are back in the diff panel"
          : "Diff view modes off - the diff panel is stock again";
      },
      errorPrefix: "Could not change diff view modes: "
    });
  }

  // --- layout: the Code tab's side-panel tabs -------------------------------
  // Ours, applies live, and off by default: it reshapes how Anthropic's own tile
  // layout is presented, so it is opt-in and this row is the way to ask for it.
  function renderPanelTabsRow(panel) {
    return renderToggleRow(panel, {
      title: "Panel tabs",
      note: "Switches the Code tab's side panel to Anthropic's own tabbed view (a tab row, a + menu and a launcher when no panel is open), as the macOS app shows it. Turning it on applies live; turning it off returns the split layout after the window reloads.",
      keywords: "layout split divider resize background live preview side by side",
      ariaLabel: "show the Code tab's side panels as tabs instead of a split layout",
      read: "panelTabsRead",
      write: "panelTabsSet",
      lockFile: "claude-desktop-extra.jsonc",
      // Opt-in: only an explicit true is on, so a shape we do not understand
      // renders as off rather than claiming a feature that is not running.
      isOn: function (res) { return res.enabled === true; },
      describe: function (on) {
        return on ? "on - side panels are tabs" : "off - stock split layout";
      },
      writeArg: function (next) { return next; },
      toast: function (next) {
        return next
          ? "Panel tabs on - the Code tab's side panel now uses tabs"
          : "Panel tabs off - reload the window to get the split layout back";
      },
      errorPrefix: "Could not change panel tabs: "
    });
  }

  // --- files: Ctrl+P quick open over the Files panel -------------------------
  // Ours, opt-in, and off by default: it adds a hotkey and a search box over
  // Anthropic's own Files panel and changes how the file index treats spaces.
  // The hotkey applies live; the index half applies to file-index workers
  // started after the switch flips (upstream restarts them on cwd change / idle),
  // so the note says "or after a restart" rather than pretending it is instant.
  function renderFilesQuickOpenRow(panel) {
    return renderToggleRow(panel, {
      title: "Files quick open",
      note: "Press Ctrl+P on the Code tab to jump to a file by typing part of its name. Off leaves the Files panel as Anthropic ships it. The hotkey applies live; the improved search reaches the file index after a restart.",
      keywords: "VS Code quick-open arrow keys Enter file tab spaces split query user service files panel filter composer @ file picker index",
      ariaLabel: "open files with Ctrl+P from a quick-open box over the Files panel",
      read: "quickOpenRead",
      write: "quickOpenSet",
      lockFile: "claude-desktop-extra.jsonc",
      isOn: function (res) { return res.enabled === true; },
      describe: function (on) {
        return on ? "on - Ctrl+P quick open, spaces split the search" : "off - stock Files panel and filter";
      },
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
  function renderCustomModelsRow(panel) {
    return renderToggleRow(panel, {
      title: "Custom models",
      note: "Adds models from Anthropic-compatible providers (DeepSeek, OpenRouter, your own gateway) to the Code tab's model picker. Sessions on them use your own key; set them up in Settings > Extra > Models. Applies live.",
      links: [{ text: "Settings > Extra > Models", kind: "models" }],
      keywords: "endpoint subscription routing reopen picker reload",
      ariaLabel: "list custom Anthropic-compatible models in the Code model picker",
      read: "customModelsRead",
      write: "customModelsSet",
      lockFile: "claude-desktop-extra.jsonc",
      isOn: function (res) { return res.enabled === true; },
      describe: function (on, res) {
        if (!res || res.configured !== true) return "off - no model configured yet (Settings > Extra > Models)";
        var n = typeof res.models === "number" ? res.models : 0;
        var noKey = (res.providers || []).filter(function (p) { return p && p.keyOk !== true; })
          .map(function (p) { return p.id; });
        var what = n + " model" + (n === 1 ? "" : "s") + " from " + (res.providers || []).length +
          " provider" + ((res.providers || []).length === 1 ? "" : "s") +
          (noKey.length ? " (no API key for " + noKey.join(", ") + ")" : "");
        if (!on) return "off - " + what + " configured";
        var rs = res.routing;
        return !rs || rs.ok ? "on - " + what
          : rs.starting ? "on - " + what + " (listed once the local forwarder has started)"
          : "on, but not listed right now - " + what + " (" + (rs.reason || "the local forwarder is not running") + ")";
      },
      writeArg: function (next) { return next; },
      toast: function (next) {
        return next
          ? "Custom models on - reload the Code tab to see them in the picker"
          : "Custom models off - the picker is stock again on the next reload";
      },
      errorPrefix: "Could not change custom models: "
    });
  }

  // --- inference: non-Anthropic models through a third-party gateway --------
  // Ours, opt-in, and off by default: it relaxes Anthropic's own check that drops
  // a gateway model whose ID does not look Anthropic from the model list. The
  // list is built at startup, so a saved change applies on the next start; the
  // read response carries what the RUNNING app started with (activeNow) next to
  // the saved value, so describe() says "after a restart" exactly while they
  // differ - the same arrangement as the transcript limits row below.
  function renderDevToolsRow(panel) {
    return renderToggleRow(panel, {
      title: "Developer tools",
      note: "Lets Ctrl+Alt+I open the browser developer tools for the focused window. The shortcut applies live; the app menu entry appears after a restart, and an organization that turned developer mode off keeps it off.",
      keywords: "Chromium DevTools Toggle Dev Tools developer_settings.json profile directory official build",
      ariaLabel: "allow developer tools (Ctrl+Alt+I)",
      read: "devToolsRead",
      write: "devToolsSet",
      lockFile: "developer_settings.json",
      // Opt-in: only an explicit true is on, exactly like upstream's own check.
      isOn: function (res) { return res.enabled === true; },
      describe: function (on) {
        return on ? "on - Ctrl+Alt+I opens DevTools"
          : "off - DevTools stay disabled, as in the official build";
      },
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
  function cubgNote(res) {
    return "Claude clicks, types and takes screenshots on a second display you start yourself (Xvfb, " +
      "Xephyr or a headless sway) while you keep working on your own desktop. Choose that display " +
      "with Set up. " + cubgApplies(res) + " While it is on and that display is not running, Computer " +
      "Use refuses to act rather than fall back to your desktop.";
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
    var noteNode = null;
    var row = renderToggleRow(host, {
      section: "Options",
      title: "Computer Use on a background display",
      // Under the Options heading renderCu draws.
      sharedSection: true,
      badge: "Experimental",
      note: cubgNote(null),
      ariaLabel: "let Computer Use work on a background display instead of your desktop",
      read: "cuBackgroundRead",
      write: "cuBackgroundSet",
      lockFile: "claude-desktop-extra.jsonc",
      // The downstream Windows build carries this page; its main side answers
      // "Linux only" and the row must not appear there.
      hideIf: function (res) { return failed(res) && /Linux only/.test(reason(res)); },
      isOn: function (res) {
        lastRes = res;
        // The note says where a change applies, which the read just told us.
        if (noteNode && cubgKwin(res)) noteNode.textContent = cubgNote(res);
        return res.enabled === true;
      },
      restartOwed: cubgRestartOwed,
      describe: function (on, res) {
        var cfg = res && res.config;
        var tail = cubgRestartOwed(on, res) ? " - after a restart (this KDE session chose its Computer Use mode at startup)" : "";
        if (on && res && res.valid === false) return "on but invalid: " + res.error + " - Computer Use refuses to act" + tail;
        if (!cfg) return (on ? "on" : "off - no display chosen yet (Set up)") + tail;
        return (on ? "on - " : "off - ") + cubgName(cfg.kind, cfg.display) + (on ? "" : " saved") + tail;
      },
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
    noteNode = row.host.querySelector(".cdbx-note");
    var aside = row.host.querySelector(".cdbx-row-aside");
    var setup = el("button", "cdbx-btn", "Set up");
    setup.type = "button";
    setup.title = "Choose the display, preview it, test it";
    setup.addEventListener("click", function () { renderCuBackground(panel); });
    if (aside) aside.insertBefore(setup, aside.firstChild);
    return row;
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
    var sess = el("div", "cdbx-note cdbx-hide");
    sess.setAttribute("data-cdbx-wlr-session", "1");
    var row = renderToggleRow(host, {
      section: "Options",
      // Under the Options heading renderCu draws.
      sharedSection: true,
      title: "Use wlroots-bridge on other Wayland compositors",
      note: "For Wayland compositors other than sway, Hyprland, niri and Umbriel that offer the wlroots protocols " +
        "(for example labwc). When the app starts, it asks wlroots-bridge whether it can serve this session and uses " +
        "it if so. Otherwise Computer Use keeps its fallback (XWayland or ydotool). Not used on GNOME or KDE. " +
        "Takes effect after a restart.",
      keywords: "labwc owlbox river wayfire wlroots bridge wayland compositor xwayland fallback probe computeruse",
      ariaLabel: "use wlroots-bridge on other Wayland compositors",
      read: "cuWlrRead",
      write: "cuWlrSet",
      lockFile: "claude-desktop-extra.jsonc",
      // The downstream Windows build carries this page; its main side answers
      // "Linux only" and the row must not appear there.
      hideIf: function (res) { return failed(res) && /Linux only/.test(reason(res)); },
      isOn: function (res) {
        lastRes = res;
        if (res.eligible === false) {
          var lost = res.lost;
          sess.textContent = "On this session" + (res.session ? " (" + res.session + ")" : "") + " this switch has no " +
            "effect: " + (lost
              ? "the desktop is named " + lost.desk + ", but " + lost.name + " is not set in Claude's environment. Start " +
                "Claude from inside the " + lost.desk + " session; on another compositor, the desktop has to carry its " +
                "own name. Your choice is kept."
              : "it is only for Wayland sessions other than GNOME and KDE where none of sway, Hyprland, niri or " +
                "Umbriel was recognised and no background display is set. Your choice is kept.");
          sess.classList.remove("cdbx-hide");
        }
        return res.enabled === true;
      },
      restartOwed: cuWlrRestartOwed,
      // "This desktop" speaks about this switch: read the status again.
      settled: function () { if (ctx && ctx.reread) ctx.reread(); },
      // A .jsonc that does not parse locks the row without having set anything.
      lockedText: function (res) { return res.broken ? "off - " + res.broken : null; },
      describe: function (on, res) {
        // Where the switch has no effect (the note above says why), never a promise.
        var used = res && res.eligible === false ? "not used on this session" : "wlroots-bridge is used where it can serve the session";
        return (on ? "on - " + used : "off - no other compositor is asked") +
          (cuWlrRestartOwed(on, res) ? " - after a restart" : "");
      },
      writeArg: function (next) { return next; },
      toast: function (next) {
        return cuWlrRestartOwed(next, lastRes) ? "Saved - restart the app for it to take effect" : "Saved";
      },
      errorPrefix: "Could not change the setting: "
    });
    if (!row) return;
    var main = row.host.querySelector(".cdbx-row-main");
    var state = main.querySelector(".cdbx-state");
    var limits = el("div", "cdbx-note", "What such a session does not get: screenshots are not filtered by app, " +
      "clicks are not checked against the window under them, and there is no Escape stop key. Cloud Cowork and " +
      "Dispatch are offered the computer tools on this session too.");
    limits.setAttribute("data-cdbx-wlr-limits", "1");
    main.insertBefore(limits, state);
    main.insertBefore(sess, state);
    return row;
  }

  // --- Cowork (Linux) and Computer Use (two Extra entries) ------------------
  // Cowork and Computer Use are upstream features everyone expects to work, so
  // they have their own pages rather than rows among the community add-ons.
  //   "Cowork (Linux)" (kind "cowork"): Cloud Cowork (the device key (TPM),
  //   cloud Cowork and Dispatch) and Local Cowork VM (KVM, vhost-vsock, the VM
  //   tools, whether the VM runs).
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
  // KVM access: the same buttons as TPM; an older preload without these gets
  // the command to run instead of a button.
  var CUS_KVM_API = ["cuStatusKvmEnable", "cuStatusKvmDisable"];
  // What enabling exposes, shown in full next to Enable. Main's confirmation
  // dialog (__cdbEx_CUS_TPM_CONFIRM) is the consent and stays short: it points
  // here for this text and the exact command.
  var CUS_RISK = "This applies to every account that logs in at this computer's screen (the active local seat), and only to /dev/tpmrm0, never /dev/tpm0. Any program such an account runs can then use the TPM, including clearing it (which destroys TPM-sealed keys such as LUKS/systemd-cryptenroll or BitLocker keys), triggering its dictionary-attack lockout, or setting its owner or lockout password. If the TPM's lockout or owner authorization is empty, set one first: tpm2_changeauth -c lockout and tpm2_changeauth -c owner.";
  var CUS_SECURITY = CUS_RISK + " Details: docs/computer-use.md in the claude-desktop-extra repository.";
  // The same for Enable KVM access (main's dialog: __cdbEx_CUS_KVM_CONFIRM).
  var CUS_KVM_RISK = "This applies to every account that logs in at this computer's screen (the active local seat), and only to /dev/kvm and /dev/vhost-vsock. Any program such an account runs can then start hardware-accelerated virtual machines, which exposes the kernel's KVM code to it; many distributions already grant /dev/kvm to every local user. It does not give root access.";
  var CUS_KVM_SECURITY = CUS_KVM_RISK + " Details: docs/cowork.md in the claude-desktop-extra repository.";

  function cuStatusApiOk() {
    return !!api && CUS_API.every(function (n) { return typeof api[n] === "function"; });
  }
  function cusKvmApiOk() {
    return !!api && CUS_KVM_API.every(function (n) { return typeof api[n] === "function"; });
  }

  // The Computer Use switches, under Options on the Computer Use page.
  var CU_ROWS = [
    renderCuCodeSessionsRow,
    renderCuAskRow,
    renderCuEscapeAbortCuRow,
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

  // One status row: the word, the fact line, the explanation, its actions.
  function cusRow(host, key, row) {
    var r = row && typeof row === "object" ? row : { status: "unknown", fact: "no answer for this row", note: "" };
    var status = CUS_WORD[r.status] ? r.status : "unknown";
    var node = el("div", "cdbx-row cdbx-cus-row");
    node.setAttribute("data-cus", key);
    var main = el("div", "cdbx-row-main");
    var title = el("div", "cdbx-id", CUS_TITLES[key]);
    var word = el("span", "cdbx-cus-st cdbx-cus-" + status, CUS_WORD[status]);
    title.appendChild(word);
    main.appendChild(title);
    main.appendChild(el("div", "cdbx-cus-fact", r.fact));
    if (r.note) main.appendChild(el("div", "cdbx-note", r.note));
    node.appendChild(main);
    var aside = el("div", "cdbx-row-aside");
    node.appendChild(aside);
    host.appendChild(node);
    return { node: node, main: main, aside: aside };
  }

  function cusButton(text, title) {
    var b = el("button", "cdbx-btn", text);
    b.type = "button";
    if (title) b.title = title;
    return b;
  }

  // A copyable command with one line saying where it runs.
  function cusCommand(host, lead, text) {
    var box = el("div", "cdbx-cus-cmd");
    box.appendChild(el("div", "cdbx-note", lead));
    box.appendChild(codeBlock(text));
    host.appendChild(box);
  }
  function cusWhere(act) {
    return act.where === "host"
      ? "Run this on the host, not inside this container or sandbox:"
      : "Run this in a terminal:";
  }

  // An Enable/Disable button's transparency block: the exact command it runs
  // (main's own string, never rebuilt here), and in "What this does" the file
  // it changes, the rule, the udev reload and how to undo it. Every command is
  // copyable, so a user can run them in a terminal instead of clicking.
  // `what` is "TPM" (default) or "KVM"; KVM adds its modules-load.d link.
  function cusPkexecInfo(host, verb, act, what) {
    if (typeof act.command !== "string" || !act.command) return;
    var kvm = what === "KVM";
    var name = kvm ? "KVM" : "TPM";
    var enable = verb === "enable";
    var box = el("div", "cdbx-cus-cmd cdbx-cus-pk");
    box.setAttribute("data-verb", verb);
    if (kvm) box.setAttribute("data-access", "kvm");
    box.appendChild(el("div", "cdbx-note", (enable ? "Enable" : "Disable") +
      " " + name + " access runs this command, which you can also run in a terminal yourself:"));
    box.appendChild(codeBlock(act.command));
    var what2 = el("details", "cdbx-cus-what");
    what2.appendChild(el("summary", "cdbx-note", "What this does"));
    function say(text, code) {
      what2.appendChild(el("div", "cdbx-note", text));
      if (code) what2.appendChild(codeBlock(code));
    }
    if (enable) {
      say("It links this package's udev rule into udev's rules directory (link -> rule file):",
        String(act.link || "") + " -> " + String(act.target || ""));
      say(kvm ? "The rule gives the user at the active local seat access to /dev/kvm and /dev/vhost-vsock, and nothing else:"
        : "The rule gives the user at the active local seat access to the TPM resource manager, and nothing else:",
        String(act.rule || ""));
      if (kvm && act.mlink) {
        say("It also links this package's modules-load.d entry, so the vhost_vsock module loads at every boot (link -> file):",
          String(act.mlink) + " -> " + String(act.mtarget || ""));
      }
    } else if (kvm) {
      say("It removes these links, and only while they point at claude-desktop-extra files:",
        String(act.link || "") + (act.mlink ? "\n" + String(act.mlink) : ""));
    } else {
      say("It removes this link, and only while it points at a claude-desktop-extra rule:", String(act.link || ""));
    }
    if (act.apply) {
      if (kvm) {
        say(enable ? "Then it loads vhost_vsock now, reloads udev and re-applies the rules to both devices, so access applies now without logging out:"
          : "Then it reloads udev:", String(act.apply));
      } else {
        say("Then it reloads udev and re-applies the rules to the TPM device" +
          (enable ? ", so access applies now without logging out:" : ":"), String(act.apply));
      }
    }
    if (enable) {
      if (kvm) {
        what2.appendChild(el("div", "cdbx-note",
          "Claude checks for the local VM once per run: restart it afterwards (Restart now appears on this page)."));
      }
      say("To undo it: Disable " + name + " access on this page, or run:", String(act.undo || ""));
      if (act.undoManual) say(kvm ? "or remove the links by hand:" : "or remove the link by hand:", String(act.undoManual));
    } else {
      what2.appendChild(el("div", "cdbx-note", kvm
        ? "Disable removes the rule and clears the access entry right away; it takes effect after restarting Claude, no relogin or reboot. The vhost_vsock module stays loaded. To turn it on again: Enable KVM access."
        : "Disable removes the rule and clears the access entry right away; it takes effect after restarting Claude, no relogin or reboot. To turn it on again: Enable TPM access."));
    }
    box.appendChild(what2);
    host.appendChild(box);
  }

  // The status block: the rows and their actions, drawn into the section
  // hosts (`hosts.status` takes the wait line and a failed read, the others
  // their section's rows). A page passes only the hosts of its own sections:
  // cloud and local (Cowork (Linux)) or cu (Computer Use).
  // `scope` is the element whose buttons a running
  // action disables; `recheck` the page's Re-check button.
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
  function cusPolicyNote(host, policy) {
    var list = cusPolicyTexts(policy);
    if (!list.length) return 0;
    var box = el("div", "cdbx-note cdbx-warn cdbx-cus-policy");
    box.setAttribute("role", "note");
    box.appendChild(el("div", "cdbx-cus-policy-lead", "Computer Use is off on this computer:"));
    var ul = el("ul", "cdbx-cubg-restr");
    list.forEach(function (r) {
      var li = el("li", null, r.text);
      li.setAttribute("data-policy", r.key);
      ul.appendChild(li);
    });
    box.appendChild(ul);
    host.appendChild(box);
    return list.length;
  }

  function renderCuStatusBlock(scope, hosts, recheck, onState) {
    var running = false;
    var all = [hosts.status, hosts.cloud, hosts.local, hosts.cu].filter(Boolean);
    function setBusy(on) {
      running = on;
      Array.prototype.forEach.call(scope.querySelectorAll(".cdbx-cus .cdbx-btn, .cdbx-cus-top .cdbx-btn"), function (b) {
        if (!b.classList.contains("cdbx-cubg-copy")) b.disabled = on || b.hasAttribute("data-off");
      });
    }

    // failure: the last Enable/Disable that did not change anything,
    // {on: "tpm" | "kvm", r}, shown under that row until the next Re-check.
    var slowTimer = null;
    // Only the newest read draws: an older one may answer after it.
    var reads = 0;
    function stopSlowTimer() { if (slowTimer !== null) { clearTimeout(slowTimer); slowTimer = null; } }
    function clearAll() { all.forEach(clear); }
    function load(failure) {
      stopSlowTimer();
      clearAll();
      var wait = el("div", "cdbx-empty cdbx-cus-wait");
      wait.setAttribute("role", "status");
      wait.setAttribute("aria-busy", "true");
      wait.appendChild(el("span", "cdbx-spin"));
      var waitText = el("span", "cdbx-cus-wait-t", "Checking this desktop...");
      wait.appendChild(waitText);
      hosts.status.appendChild(wait);
      // One timer: the bridge check normally answers at once; only a hung
      // portal makes it run to main's 8 s timeout.
      slowTimer = setTimeout(function () {
        slowTimer = null;
        waitText.textContent = "Checking this desktop... This can take up to 8 seconds.";
      }, 2000);
      recheck.disabled = true;
      var mine = ++reads;
      api.cuStatusRead().then(function (st) {
        if (mine !== reads) return;
        stopSlowTimer();
        recheck.disabled = false;
        clearAll();
        if (failed(st)) {
          hosts.status.appendChild(el("div", "cdbx-error", "The status is unavailable: " + reason(st)));
          return;
        }
        draw(st, failure);
        if (typeof onState === "function") onState(st);
      }, function (err) {
        if (mine !== reads) return;
        stopSlowTimer();
        recheck.disabled = false;
        clearAll();
        hosts.status.appendChild(el("div", "cdbx-error", "The status is unavailable: " + (err && err.message ? err.message : String(err))));
      });
    }

    // Enable/Disable TPM or KVM access. Main asks for consent and runs pkexec;
    // the page only names the action.
    function accessAction(on, which) {
      if (running) return;
      var name = on === "kvm" ? "KVM" : "TPM";
      var call = on === "kvm" ? (which === "enable" ? api.cuStatusKvmEnable : api.cuStatusKvmDisable)
        : (which === "enable" ? api.cuStatusTpmEnable : api.cuStatusTpmDisable);
      if (typeof call !== "function") return;
      setBusy(true);
      call().then(function (r) {
        setBusy(false);
        if (!failed(r)) {
          toast((r.changed ? "Done: " + r.message : "No change needed: " + r.message) + (r.note ? " " + r.note : ""));
          load(null);
          return;
        }
        // cancelled (polkit), declined (main's dialog), cooldown (main refused
        // a quick retry): a toast only, no command block under the row.
        var quiet = r && (r.code === "cancelled" || r.code === "declined" || r.code === "cooldown");
        if (r && r.code === "cancelled") toast("Not changed: authentication was cancelled", true);
        else if (r && r.code === "declined") toast("Not changed: Enable " + name + " access was not confirmed", true);
        else toast("Not changed: " + reason(r), true);
        load(quiet ? null : { on: on, r: r });
      }, function (err) {
        setBusy(false);
        toast("Not changed: " + (err && err.message ? err.message : String(err)), true);
        load(null);
      });
    }

    // Off-state: the button is greyed with its reason; the command block stays.
    function offNote(row, verb, act) {
      if (typeof act.disabled !== "string" || !act.disabled) return;
      var n = el("div", "cdbx-note cdbx-cus-off", act.disabled);
      n.setAttribute("data-verb", verb);
      row.main.appendChild(n);
    }
    function offBtn(b, act) {
      if (typeof act.disabled === "string" && act.disabled) { b.disabled = true; b.setAttribute("data-off", "1"); b.title = act.disabled; }
    }
    // The Enable / Disable pair of one access (TPM or KVM) on its row.
    function accessActs(row, on, en, dis, security) {
      var name = on === "kvm" ? "KVM" : "TPM";
      var what = on === "kvm" ? "KVM" : undefined;
      var hasCall = on === "kvm" ? cusKvmApiOk() : true;
      if (en && typeof en === "object") {
        row.main.appendChild(el("div", "cdbx-note cdbx-cus-sec", security));
        if (en.kind === "pkexec" && hasCall) {
          var enable = cusButton("Enable " + name + " access", on === "kvm"
            ? "Asks you to confirm, then for an administrator password, then lets this session use /dev/kvm and /dev/vhost-vsock"
            : "Asks you to confirm, then for an administrator password, then lets this session use the TPM");
          enable.addEventListener("click", function () { accessAction(on, "enable"); });
          offBtn(enable, en);
          row.aside.appendChild(enable);
          offNote(row, "enable", en);
          cusPkexecInfo(row.main, "enable", en, what);
        } else if (en.kind === "pkexec") {
          offNote(row, "enable", en);
          cusCommand(row.main, "Run this in a terminal:", String(en.command || ""));
        } else if (en.kind === "nixos") {
          offNote(row, "enable", en);
          cusCommand(row.main, "Add this to your NixOS configuration, then rebuild and restart Claude:", String(en.text || ""));
        } else if (en.kind === "command") {
          offNote(row, "enable", en);
          cusCommand(row.main, cusWhere(en), String(en.text || ""));
        }
      }
      if (dis && typeof dis === "object") {
        if (dis.kind === "pkexec" && hasCall) {
          var disable = cusButton("Disable " + name + " access", on === "kvm"
            ? "Removes this package's KVM rule and module links and clears the access entry; takes effect after restarting Claude"
            : "Removes this package's TPM rule link and clears the access entry; takes effect after restarting Claude");
          disable.addEventListener("click", function () { accessAction(on, "disable"); });
          offBtn(disable, dis);
          row.aside.appendChild(disable);
          offNote(row, "disable", dis);
          cusPkexecInfo(row.main, "disable", dis, what);
        } else if (dis.kind === "pkexec") {
          offNote(row, "disable", dis);
          cusCommand(row.main, "To turn " + name + " access off again - run this in a terminal:", String(dis.command || ""));
        } else if (dis.kind === "command") {
          offNote(row, "disable", dis);
          cusCommand(row.main, "To turn " + name + " access off again - " + cusWhere(dis).charAt(0).toLowerCase() + cusWhere(dis).slice(1),
            String(dis.text || ""));
        }
      }
    }
    function failBlock(row, failure, on) {
      if (!failure || failure.on !== on) return;
      row.main.appendChild(el("div", "cdbx-error cdbx-cus-fail", "Not changed: " + reason(failure.r)));
      if (typeof failure.r.command === "string" && failure.r.command) {
        cusCommand(row.main, "Run this in a terminal instead:", failure.r.command);
      }
    }

    function draw(st, failure) {
      var help = scope.querySelector(".cdbx-cus-help");
      if (help) fillCusHelp(help, st.mode);
      var rows = st.rows || {};
      var acts = st.actions || {};
      var canRestart = typeof api.appRelaunch === "function";
      var restartOk = acts.restart === true && canRestart;

      // Only the sections of the page that asked are drawn.
      if (hosts.cloud) drawCloud(rows, acts, restartOk, failure);
      if (hosts.local) drawLocal(rows, acts, canRestart, failure);
      if (hosts.cu) drawCu(st, rows, acts);
    }

    // Cloud Cowork: the device key (TPM) and this run's device state.
    function drawCloud(rows, acts, restartOk, failure) {
      var tpm = cusRow(hosts.cloud, "tpm", rows.tpm);
      accessActs(tpm, "tpm", acts.tpmEnable, acts.tpmDisable, CUS_SECURITY);
      if (typeof acts.tssCommand === "string" && acts.tssCommand) {
        cusCommand(tpm.main, "This session did not get access from the rule (not the active local seat, or no logind). " +
          "Add yourself to the TPM group instead, then log out and back in:", acts.tssCommand);
      }
      if (restartOk) tpm.aside.appendChild(restartButton());
      failBlock(tpm, failure, "tpm");
      var cloud = cusRow(hosts.cloud, "cloud", rows.cloud);
      if (restartOk) cloud.aside.appendChild(restartButton());
    }

    // Local Cowork VM: KVM, vhost-vsock, the VM tools and whether it runs.
    function drawLocal(rows, acts, canRestart, failure) {
      if (rows.kvm || rows.vsock || rows.vmTools || rows.vm) {
        var kvm = cusRow(hosts.local, "kvm", rows.kvm);
        accessActs(kvm, "kvm", acts.kvmEnable, acts.kvmDisable, CUS_KVM_SECURITY);
        if (typeof acts.kvmGroupCommand === "string" && acts.kvmGroupCommand) {
          cusCommand(kvm.main, "Without a local seat (remote login, no logind) the rule gives this session nothing. " +
            "Add yourself to the device's group instead, then log out and back in:", acts.kvmGroupCommand);
        }
        if (acts.vmRestart === true && canRestart) kvm.aside.appendChild(restartButton());
        failBlock(kvm, failure, "kvm");
        var vsock = cusRow(hosts.local, "vsock", rows.vsock);
        if (typeof acts.vsockCommand === "string" && acts.vsockCommand) {
          cusCommand(vsock.main, "Load the module now (Enable KVM access also loads it at every boot):", acts.vsockCommand);
        }
        cusRow(hosts.local, "vmTools", rows.vmTools);
        cusRow(hosts.local, "vm", rows.vm);
      } else {
        hosts.local.appendChild(el("div", "cdbx-note cdbx-cus-old",
          "This build's main side does not report the local VM - reinstall to pick it up."));
      }
    }

    // Computer Use: policy restrictions first (they explain "off"
    // completely), then this desktop.
    function drawCu(st, rows, acts) {
      var restricted = cusPolicyNote(hosts.cu, st.policy);
      var desk = cusRow(hosts.cu, "desktop", rows.desktop);
      if (restricted) {
        desk.main.appendChild(el("div", "cdbx-note cdbx-cus-policy-row",
          "Computer Use stays off while the restriction above applies; this row checks only the desktop side."));
      }
      // Status facts (not policies), each only when it applies.
      var lk = st.lock && typeof st.lock === "object" ? st.lock : null;
      if (lk && lk.state === "held") {
        cusRow(hosts.cu, "lock", { status: "action",
          fact: (lk.kind === "code" ? "A Code session" : "A Claude session") + " is using Computer Use right now.",
          note: "Only one session controls this computer at a time; other sessions are refused until it is done. To free it, " +
            "let that session's task finish or stop that session. The hold lives only in the running app: if it does not " +
            "clear after that session has ended, restarting Claude clears it." });
      } else if (lk && lk.state === "unknown") {
        cusRow(hosts.cu, "lock", { status: "unknown", fact: "Could not read whether a session is using Computer Use right now.", note: "" });
      }
      var ssh = st.policy && st.policy.sshCli && st.policy.sshCli.state;
      if (ssh === "on") {
        cusRow(hosts.cu, "ssh", { status: "na",
          fact: "Computer Use is not available to sessions whose Claude Code runs on another computer over SSH.",
          note: "Anthropic's server has this rule on for your account. If your session runs Claude Code on a remote host " +
            "over SSH, start a session on this computer to use Computer Use here." });
      }
      var shots = cusShotsLine(st.screenshots);
      if (shots) {
        var sl = el("div", "cdbx-note cdbx-cus-shots", shots);
        sl.setAttribute("data-filtering", String(st.screenshots.ask === false && st.screenshots.kwin !== true ? "off" : st.screenshots.filtering));
        desk.main.appendChild(sl);
      }
      if (acts.resetScreenSharing === true) {
        var reset = cusButton("Reset screen sharing", "Forget the remembered screen-sharing choice; the next Computer Use task asks again");
        reset.addEventListener("click", function () {
          if (running) return;
          setBusy(true);
          api.cuStatusResetScreenSharing().then(function (r) {
            setBusy(false);
            if (failed(r)) toast("Could not reset screen sharing: " + reason(r), true);
            else toast((r.lines || []).join("\n") || "Screen sharing reset");
            load(null);
          }, function (err) {
            setBusy(false);
            toast("Could not reset screen sharing: " + (err && err.message ? err.message : String(err)), true);
            load(null);
          });
        });
        desk.aside.appendChild(reset);
      }
    }

    // Re-check, also for a switch whose change the status reports (the caller
    // gets it); while an action runs, its own end reads again.
    function reread() { if (!running) load(null); }
    recheck.addEventListener("click", reread);
    load(null);
    return reread;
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
  var CUS_HELP_LOCAL = "Local: the VM on this computer. It needs KVM (see Local Cowork VM below), and it is the only option in 3P mode.";
  var CUS_HELP_1P = [
    "Cloud: Anthropic's cloud VM. It reaches this computer's files and commands through the device link; Computer Use (screen and input) also needs the device key (see Cloud Cowork below).",
    CUS_HELP_LOCAL,
    "The header icon tells you which: a laptop marked \"Connected\" is a cloud task linked to this computer; a slashed cloud, \"Only on this computer\", is a local task.",
    "Switching: if your organization offers the choice, a cloud / local toggle (Beta) sits above the composer of a new task. Otherwise the app decides: a task with a local folder or Space, Dispatch, or an Auto or Skip-approvals mode the cloud cannot run runs locally; plain chats and tasks run in the cloud. A running task can be moved with \"Continue in cloud...\" or back to this computer.",
    "Organization admins control this in claude.ai Admin settings: Cowork -> \"Cowork in the cloud\" (and \"Chat and Cowork unified\": when on, chat and Cowork are one surface and no separate toggle is shown), and Capabilities -> Remote sessions -> \"Computer access\" and \"Require trusted devices\" (trusted devices = the device key)."
  ];
  var CUS_HELP_3P = [CUS_HELP_LOCAL, "Cloud Cowork is not available in 3P mode."];

  // Fills the help block for "1p" or "3p", keeping whether it is open.
  function fillCusHelp(box, mode) {
    var m = mode === "3p" ? "3p" : "1p";
    if (box.getAttribute("data-mode") === m) return;
    box.setAttribute("data-mode", m);
    var open = box.open;
    clear(box);
    box.appendChild(el("summary", "cdbx-note", "How Cowork chooses where a task runs"));
    (m === "3p" ? CUS_HELP_3P : CUS_HELP_1P).forEach(function (t) { box.appendChild(el("div", "cdbx-note", t)); });
    var links = el("div", "cdbx-note cdbx-cus-help-links");
    (m === "3p" ? [["docs/cowork.md", CUS_HELP_DOC]] : CUS_HELP_LINKS_1P).forEach(function (l, i) {
      if (i) links.appendChild(document.createTextNode(" - "));
      var a = el("a", "cdbx-cus-help-link", l[0]);
      a.href = l[1];
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      links.appendChild(a);
    });
    box.appendChild(links);
    box.open = open;
  }

  // The parts both pages share: the title with Re-check, the sub text, and one
  // element per section. hosts.status holds the wait line and a failed read;
  // the others (cusHost) take their section's rows.
  function cusPage(panel, title, sub) {
    clear(panel);
    var top = el("div", "cdbx-cus-top");
    top.appendChild(el("div", "cdbx-h1", title));
    var recheck = cusButton("Re-check", "Run the checks again");
    top.appendChild(recheck);
    panel.appendChild(top);
    panel.appendChild(el("div", "cdbx-sub", sub));
    return recheck;
  }
  function cusStatusHost(panel, hosts, recheck) {
    if (cuStatusApiOk()) {
      hosts.status = el("div", "cdbx-cus cdbx-cus-status");
      panel.appendChild(hosts.status);
      return true;
    }
    recheck.remove();
    panel.appendChild(el("div", "cdbx-error",
      "This build's preload does not expose the Cowork and Computer Use status bridge - reinstall to pick it up."));
    return false;
  }
  // `id` is the data-cdbx-section value a deep link scrolls to.
  function cusSection(panel, id, title) {
    var wrap = el("div", "cdbx-cus-section");
    wrap.setAttribute("data-cdbx-section", id);
    var head = el("div", "cdbx-sec-h");
    head.appendChild(el("span", "cdbx-sec-t", title));
    wrap.appendChild(head);
    panel.appendChild(wrap);
    return wrap;
  }
  function cusHost(wrap) {
    var host = el("div", "cdbx-cus");
    wrap.appendChild(host);
    return host;
  }
  // One line that links to the other page (setLinkedText).
  function cusCrossNote(host, text, link) {
    var note = el("div", "cdbx-note cdbx-cus-foot");
    note.setAttribute("data-cdbx-cross", link.kind);
    setLinkedText(note, text, [link]);
    host.appendChild(note);
  }
  function cusDiagnoseNote(host) {
    var note = el("div", "cdbx-note cdbx-cus-foot",
      "Full report for an issue: run claude-desktop --diagnose in a terminal.");
    note.setAttribute("data-cdbx-diagnose", "");
    host.appendChild(note);
  }
  // A search result opens the page at one of its rows or sections.
  function cusGoTo(panel, target) {
    if (!target) return;
    if (target.rowTitle) {
      flashRowByTitle(panel, target.rowTitle);
    } else if (target.section) {
      var secNode = panel.querySelector('[data-cdbx-section="' + target.section + '"]');
      if (secNode) {
        try { secNode.scrollIntoView({ block: "start" }); } catch (e) {}
      }
    }
  }

  // Extra -> Cowork (Linux): the help block, then Cloud Cowork and Local Cowork
  // VM. It has no switches, so no jsonc footnote either.
  function renderCowork(panel, target) {
    var recheck = cusPage(panel, "Cowork (Linux)",
      "Cowork runs each task in Anthropic's cloud or in a VM on this computer. Cloud tasks reach this desktop only " +
      "when it connects as a device with a key kept in its TPM; the local VM needs KVM.");

    var help = el("details", "cdbx-cus-what cdbx-cus-help");
    fillCusHelp(help, null);
    panel.appendChild(help);

    var hosts = {};
    var apiOk = cusStatusHost(panel, hosts, recheck);
    var cloud = cusSection(panel, "cloud", "Cloud Cowork");
    var local = cusSection(panel, "local", "Local Cowork VM");
    if (apiOk) {
      hosts.cloud = cusHost(cloud);
      hosts.local = cusHost(local);
    }
    cusCrossNote(panel, "Computer Use on this desktop and its switches: Settings > Extra > Computer Use.",
      { text: "Settings > Extra > Computer Use", kind: "cu" });
    if (apiOk) {
      cusDiagnoseNote(panel);
      renderCuStatusBlock(panel, hosts, recheck);
    }
    cusGoTo(panel, target);
  }

  // Extra -> Computer Use: Status (this desktop), then Options (our switches).
  function renderCu(panel, target) {
    var recheck = cusPage(panel, "Computer Use",
      "With Computer Use, Claude sees and controls the apps on this desktop. Code sessions and local Cowork use it " +
      "directly; cloud Cowork and Dispatch also need this computer's device key.");

    var hosts = {};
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
    var apiOk = cusStatusHost(panel, hosts, recheck);
    var status = cusSection(panel, "status", "Status");
    if (apiOk) hosts.cu = cusHost(status);
    cusCrossNote(status, "Device key for cloud Cowork and Dispatch: Settings > Extra > Cowork (Linux) > Cloud Cowork.",
      { text: "Settings > Extra > Cowork (Linux) > Cloud Cowork", kind: "cowork", section: "cloud" });
    if (apiOk) {
      cusDiagnoseNote(status);
      ctx.reread = renderCuStatusBlock(panel, hosts, recheck, function (st) {
        ctx.status = st;
        ctx.watchers.forEach(function (fn) { fn(st); });
      });
    }

    // The switches share this one "Options" heading (each row passes
    // sharedSection); it goes again when no switch row is there to carry it.
    // The background-display row opens its setup page in the whole panel.
    var opts = cusSection(panel, "options", "Options");
    var rows = 0;
    CU_ROWS.forEach(function (render) { if (render(opts, panel, ctx)) rows++; });
    if (!rows) opts.remove();
    jsoncFootnote(panel);
    cusGoTo(panel, target);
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
  function codeBlock(text) {
    var wrap = el("div", "cdbx-cubg-code");
    var pre = el("pre", "cdbx-cubg-pre", text);
    var copy = el("button", "cdbx-btn cdbx-cubg-copy", "Copy");
    copy.type = "button";
    copy.addEventListener("click", function () {
      copyTextWithFallback(text, pre);
    });
    wrap.appendChild(pre);
    wrap.appendChild(copy);
    return wrap;
  }

  function cubgSection(host, text) {
    var head = el("div", "cdbx-sec-h");
    head.appendChild(el("span", "cdbx-sec-t", text));
    host.appendChild(head);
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
  function cubgRecipes(host, tools, candidates) {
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
      var box = el("div", "cdbx-cubg-recipe");
      box.appendChild(el("div", "cdbx-id", title));
      if (note) box.appendChild(el("div", "cdbx-note", note));
      missing.forEach(function (m) { box.appendChild(el("div", "cdbx-note cdbx-cubg-pkg", "Install " + CUBG_PKGS[m])); });
      box.appendChild(codeBlock(code));
      host.appendChild(box);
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
    clear(panel);
    var back = el("button", "cdbx-btn cdbx-cubg-back", "Back to Computer Use");
    back.type = "button";
    back.addEventListener("click", function () { renderCu(panel); });
    panel.appendChild(back);
    var h1 = el("div", "cdbx-h1", "Computer Use on a background display");
    h1.appendChild(experimentalBadge());
    panel.appendChild(h1);
    var intro = "Display 1 is your desktop, where you chat with Claude and keep working. Display 2 is a separate " +
      "display that Claude clicks, types and takes screenshots on, so it never moves your mouse or " +
      "steals your focus. You start display 2 yourself (recipes below) and stop it when you are done; " +
      "this page only chooses it. ";
    var sub = el("div", "cdbx-sub", intro + cubgApplies(null));
    panel.appendChild(sub);
    if (!cubgApiOk()) {
      panel.appendChild(el("div", "cdbx-error",
        "This build's preload does not expose the background display bridge - reinstall to pick it up."));
      return;
    }
    var page = el("div", "cdbx-cubg");
    panel.appendChild(page);
    var status = el("div", "cdbx-empty", "Reading the configuration...");
    page.appendChild(status);
    api.cuBackgroundRead().then(function (st) {
      status.remove();
      if (failed(st)) {
        page.appendChild(el("div", "cdbx-error", "The configuration is unavailable: " + reason(st)));
        return;
      }
      sub.textContent = intro + cubgApplies(st);
      drawCuBackground(panel, page, st);
    }, function (err) {
      status.className = "cdbx-error";
      status.textContent = "The configuration is unavailable: " + (err && err.message ? err.message : String(err));
    });
  }

  function drawCuBackground(panel, page, st) {
    var locked = !!st.lockedByJsonc;
    var cfg = st.config;
    function redraw() { renderCuBackground(panel); }
    function save(arg, okText) {
      return api.cuBackgroundSet(arg).then(function (r) {
        if (failed(r)) { toast("Could not save: " + reason(r), true); return; }
        // The env map a settings file carried belongs to one display; the main
        // side drops it when the display changes and says so.
        toast(okText + (r.envDropped ? " - the env map in the settings file was for the previous display and was removed" : ""));
        redraw();
      }, function (err) {
        toast("Could not save: " + (err && err.message ? err.message : String(err)), true);
      });
    }

    if (locked) {
      var lock = el("div", "cdbx-notice cdbx-info cdbx-cubg-locked");
      lock.appendChild(el("div", "cdbx-notice-title", "Set in claude-desktop-extra.jsonc - read-only here"));
      lock.appendChild(el("div", "cdbx-notice-body",
        "The hand-edited file wins over this page. Edit computerUseBackgroundDisplay there to change it; " +
        "previews and Test still work."));
      if (st.path) lock.appendChild(pathRow("", st.path, cfgLocation(st.path)));
      page.appendChild(lock);
    }

    // A KDE session that chose its executor at startup needs a restart for a
    // change made here (or with the switch) to take effect.
    if (cubgRestartOwed(!!st.enabled, st) && typeof api.appRelaunch === "function") {
      var rn = el("div", "cdbx-notice cdbx-info cdbx-cubg-restart");
      rn.appendChild(el("div", "cdbx-notice-title", "Restart to apply"));
      rn.appendChild(el("div", "cdbx-notice-body",
        "This KDE session chose its Computer Use mode when the app started, so the switch takes effect " +
        "after a restart. Until then Computer Use keeps the mode it started with, or refuses with a restart hint."));
      rn.appendChild(restartButton());
      page.appendChild(rn);
    }

    // The .jsonc could not be read at all: the setting comes from the .json.
    if (st.note) page.appendChild(el("div", "cdbx-note cdbx-warn cdbx-cubg-filenote", st.note));

    // --- status of the configured display ---------------------------------
    cubgSection(page, "Status");
    var stList = el("div", "cdbx-list");
    var stRow = el("div", "cdbx-row");
    var stMain = el("div", "cdbx-row-main");
    stMain.appendChild(el("div", "cdbx-id", cfg ? cubgName(cfg.kind, cfg.display) : "No display chosen"));
    var stLine = el("div", "cdbx-state cdbx-cubg-status");
    stMain.appendChild(stLine);
    stMain.appendChild(el("div", "cdbx-note",
      "While the switch is on, Computer Use works only on this display. If it is not running, every " +
      "Computer Use action is refused - it never falls back to your desktop. Turn the switch off to " +
      "use your desktop again."));
    stRow.appendChild(stMain);
    var stAside = el("div", "cdbx-row-aside");
    var test = el("button", "cdbx-btn cdbx-cubg-test", "Test");
    test.type = "button";
    test.disabled = !cfg;
    test.title = cfg ? "Take a screenshot and move the pointer on " + cfg.display : "Choose a display first";
    var refresh = el("button", "cdbx-btn cdbx-cubg-refresh", "Refresh");
    refresh.type = "button";
    refresh.addEventListener("click", redraw);
    stAside.appendChild(test);
    stAside.appendChild(refresh);
    if (st.enabled && !locked) {
      var off = el("button", "cdbx-btn", "Turn off");
      off.type = "button";
      off.addEventListener("click", function () {
        off.disabled = true;
        save({ enabled: false }, "Background display off - " + (cubgKwin(st)
          ? "restart the app for it to take effect on this KDE session" : "applies from the next Computer Use start"));
      });
      stAside.appendChild(off);
    }
    stRow.appendChild(stAside);
    stList.appendChild(stRow);
    page.appendChild(stList);
    var testOut = el("div", "cdbx-cubg-testout");
    page.appendChild(testOut);

    var sw = st.enabled ? "On" : "Off";
    if (st.enabled && st.valid === false) {
      stLine.textContent = "On, but the setting is invalid: " + st.error + " - Computer Use refuses to act until it is fixed or switched off.";
      stLine.classList.add("cdbx-warn");
    } else if (!cfg) {
      stLine.textContent = sw + " - choose a display below.";
    } else {
      stLine.textContent = sw + " - checking " + cfg.display + "...";
      api.cuBackgroundProbe(cfg.kind, cfg.display).then(function (p) {
        var running = !failed(p) && p.running === true;
        stLine.textContent = sw + " - " + (running ? (p.supported ? "running" : "running but not supported") : "not running") +
          ": " + cubgProbeLine(p) + (st.enabled && !(running && p.supported) ? ". Computer Use refuses to act until it runs." : "");
        stLine.classList.toggle("cdbx-warn", !!st.enabled && !(running && p.supported));
      }, function (err) {
        stLine.textContent = sw + " - could not check: " + (err && err.message ? err.message : String(err));
      });
    }

    test.addEventListener("click", function () {
      test.disabled = true;
      clear(testOut);
      testOut.appendChild(el("div", "cdbx-note", "Testing " + cfg.display + "..."));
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
        testOut.appendChild(el("div", r.ok ? "cdbx-note" : "cdbx-note cdbx-warn",
          r.ok ? "Test passed - Computer Use can work on " + r.display + "." : "Test failed: " + reason(r)));
        testOut.appendChild(ul);
        cubgImage(testOut, r.dataUrl, "Screenshot of " + r.display);
      }, function (err) {
        test.disabled = false;
        clear(testOut);
        testOut.appendChild(el("div", "cdbx-error", "Test failed: " + (err && err.message ? err.message : String(err))));
      });
    });

    // --- the displays on this machine --------------------------------------
    cubgSection(page, "Displays");
    var list = el("div", "cdbx-list cdbx-cubg-cands");
    var listNote = el("div", "cdbx-empty", "Looking for displays...");
    page.appendChild(listNote);
    page.appendChild(list);

    // --- recipes ------------------------------------------------------------
    cubgSection(page, "Start display 2");
    var recipes = el("div", "cdbx-cubg-recipes");
    page.appendChild(recipes);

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
      cands.forEach(function (c) { list.appendChild(candidateRow(c)); });
      api.cuBackgroundTools().then(function (tr) {
        cubgRecipes(recipes, failed(tr) ? {} : tr.tools, cands);
      }, function () { cubgRecipes(recipes, {}, cands); });
    }, function (err) {
      listNote.className = "cdbx-error";
      listNote.textContent = "Could not list displays: " + (err && err.message ? err.message : String(err));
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
      var wrap = el("div", "cdbx-cubg-cand" + (c.own ? " cdbx-cubg-own" : ""));
      wrap.setAttribute("data-display", c.display);
      var node = el("div", "cdbx-row");
      var main = el("div", "cdbx-row-main");
      var chosen = cfg && cfg.kind === c.kind && cfg.display === c.display;
      main.appendChild(el("div", "cdbx-id", (c.own ? "Display 1 - your desktop (" + c.display + ")" : cubgName(c.kind, c.display)) +
        (chosen ? " - chosen" : "")));
      var line = el("div", "cdbx-state");
      main.appendChild(line);
      node.appendChild(main);
      wrap.appendChild(node);
      if (c.own || !c.selectable) {
        line.textContent = "Where you chat and work - never used as display 2.";
        return wrap;
      }
      var aside = el("div", "cdbx-row-aside");
      var prev = el("button", "cdbx-btn cdbx-cubg-preview", "Show preview");
      prev.type = "button";
      var pick = el("button", "cdbx-btn cdbx-cubg-select", chosen ? "Chosen" : "Select");
      pick.type = "button";
      pick.disabled = locked || chosen;
      if (locked) pick.title = "Set in claude-desktop-extra.jsonc - edit that file to change it";
      aside.appendChild(prev);
      aside.appendChild(pick);
      node.appendChild(aside);
      var extra = el("div", "cdbx-cubg-extra");
      wrap.appendChild(extra);
      var shot = el("div", "cdbx-cubg-shot");
      wrap.appendChild(shot);

      line.textContent = "Checking...";
      probeLimited(c.kind, c.display).then(function (p) {
        line.textContent = cubgProbeLine(p);
        if (!failed(p) && p.running === true && p.supported === false) {
          line.classList.add("cdbx-warn");
          pick.disabled = true;
          pick.title = p.reason || "not supported";
        }
        if (!failed(p) && p.running === true) cubgRestrictions(extra, p);
      }, function (err) {
        line.textContent = "Could not check: " + (err && err.message ? err.message : String(err));
      });

      // On demand only: a screenshot of every display on open would be a
      // burst of captures nobody asked for.
      prev.addEventListener("click", function () {
        prev.disabled = true;
        clear(shot);
        shot.appendChild(el("div", "cdbx-note", "Taking a screenshot..."));
        api.cuBackgroundThumbnail(c.kind, c.display).then(function (t) {
          prev.disabled = false;
          prev.textContent = "Refresh preview";
          clear(shot);
          if (failed(t)) { shot.appendChild(el("div", "cdbx-note cdbx-warn", "No preview: " + reason(t))); return; }
          cubgImage(shot, t.dataUrl, "Preview of " + c.display);
        }, function (err) {
          prev.disabled = false;
          clear(shot);
          shot.appendChild(el("div", "cdbx-note cdbx-warn", "No preview: " + (err && err.message ? err.message : String(err))));
        });
      });

      pick.addEventListener("click", function () {
        if (pick.disabled) return;
        pick.disabled = true;
        save({ enabled: true, kind: c.kind, display: c.display },
          c.display + " chosen and switched on - " + (cubgKwin(st)
            ? "restart the app for it to take effect on this KDE session" : "applies from the next Computer Use start"));
      });
      return wrap;
    }
  }

  function renderAllowNonAnthropicModelsRow(panel) {
    return renderToggleRow(panel, {
      title: "Allow non-Anthropic models",
      note: "Keeps models such as DeepSeek, Qwen, GLM or Kimi in the model list when you use a third-party (3P) gateway. 3P mode only: set it while in 3P mode. Takes effect after a restart.",
      keywords: "gpt-oss model IDs filter gateway Claude-3p default model fallback",
      ariaLabel: "allow non-Anthropic models from a third-party gateway in the model list",
      read: "allowNonAnthropicModelsRead",
      write: "allowNonAnthropicModelsSet",
      lockFile: "claude-desktop-extra.jsonc",
      // Opt-in: only an explicit true is on, so a shape we do not understand
      // renders as off rather than claiming a feature that is not running.
      isOn: function (res) { return res.enabled === true; },
      describe: function (on, res) {
        // `on` is the switch as shown now; res.activeNow is what the running app
        // was started with - they differ for exactly as long as a restart is owed.
        var pending = on !== (res.activeNow === true);
        if (on) {
          return pending ? "on - non-Anthropic gateway models after a restart"
            : "on - the model list keeps non-Anthropic gateway models";
        }
        return pending ? "off - filtered to Anthropic models after a restart"
          : "off - the model list is filtered to Anthropic models";
      },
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

  function makeCollapsible(rowNode, aside, bodyId, openLabel, closeLabel) {
    if (!rowNode || !aside) return null;
    rowNode.classList.add("cdbx-row-wide");
    var btn = el("button", "cdbx-btn cdbx-fold-btn");
    btn.type = "button";
    btn.setAttribute("aria-expanded", "false");
    btn.setAttribute("aria-controls", bodyId);
    var lbl = document.createElement("span");
    lbl.textContent = openLabel;
    var svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("class", "cdbx-fold-chev");
    svg.setAttribute("viewBox", "0 0 12 12");
    svg.setAttribute("aria-hidden", "true");
    var path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", "M3 4.5l3 3 3-3");
    path.setAttribute("fill", "none");
    path.setAttribute("stroke", "currentColor");
    path.setAttribute("stroke-width", "1.5");
    path.setAttribute("stroke-linecap", "round");
    path.setAttribute("stroke-linejoin", "round");
    svg.appendChild(path);
    btn.appendChild(lbl);
    btn.appendChild(svg);
    aside.insertBefore(btn, aside.firstChild);
    var body = el("div", "cdbx-fold-body");
    body.id = bodyId;
    body.hidden = true;
    rowNode.appendChild(body);
    var open = false;
    function setOpen(next) {
      open = !!next;
      body.hidden = !open;
      btn.setAttribute("aria-expanded", open ? "true" : "false");
      lbl.textContent = open ? closeLabel : openLabel;
    }
    btn.addEventListener("click", function () { setOpen(!open); });
    return { btn: btn, body: body, isOpen: function () { return open; }, setOpen: setOpen };
  }

  // --- Code: explicit additional authors, scoped to a GitHub server ---------
  function renderAutoFixAuthorRow(panel) {
    var api = window.cdbExtra;
    if (!api || typeof api.autoFixAuthorRead !== "function" || typeof api.autoFixAuthorSet !== "function") return;
    var spec = {
      title: "Trusted Auto-fix PR authors",
      note: "Lets Auto-fix also handle PRs opened by other GitHub users or bots. Empty by default, so only " +
        "the signed-in gh user counts; add one host/login per line, for example github.com/my-app[bot]. " +
        "Applies live to future attempts.",
      keywords: "binding discovery branch model-requested authentication PR scope origin age consent race " +
        "checks URLs wildcards GitHub App does not enable Auto-fix"
    };
    var head = el("div", "cdbx-sec-h");
    var host = el("div", "cdbx-list");
    var row = el("div", "cdbx-row");
    var main = el("div", "cdbx-row-main");
    main.appendChild(el("div", "cdbx-id", spec.title));
    main.appendChild(el("div", "cdbx-note", spec.note));
    var label = el("label", "cdbx-note", "Additional trusted authors (one host/login per line)");
    label.htmlFor = "cdbx-autofix-authors";
    var area = el("textarea", "cdbx-area");
    var editor = el("div", "cdbx-areawrap");
    editor.appendChild(area);
    area.id = label.htmlFor;
    area.rows = 4;
    area.maxLength = 18000;
    area.spellcheck = false;
    area.placeholder = "github.com/my-app[bot]";
    area.disabled = true;
    var save = el("button", "cdbx-btn", "Save trusted authors");
    save.type = "button";
    save.disabled = true;
    var state = el("div", "cdbx-state", "Loading...");
    state.setAttribute("role", "status");
    state.setAttribute("aria-live", "polite");
    main.appendChild(state);
    row.appendChild(main);
    var aside = el("div", "cdbx-row-aside");
    row.appendChild(aside);
    var fold = makeCollapsible(row, aside, "cdbx-autofix-authors-body", "Edit", "Hide");
    fold.body.appendChild(label); fold.body.appendChild(editor); fold.body.appendChild(save);
    host.appendChild(row); panel.appendChild(head); panel.appendChild(host);
    var busy = false, locked = true;
    function show(res) {
      if (failed(res) || !Array.isArray(res.entries)) {
        state.textContent = "Unavailable: " + reason(res); return;
      }
      locked = !!res.lockedByJsonc;
      area.value = res.entries.join("\n");
      area.disabled = locked; save.disabled = locked;
      state.textContent = (res.warning || (res.entries.length + " additional trusted author(s)")) +
        (locked ? " - set in claude-desktop-extra.jsonc; edit that file to change this" : " - applies live");
    }
    api.autoFixAuthorRead().then(show, function (e) { state.textContent = "Unavailable: " + String(e); });
    save.addEventListener("click", function () {
      if (busy || locked) return;
      var entries = area.value.split(/\r?\n/).map(function (s) { return s.trim(); }).filter(Boolean);
      busy = true; save.disabled = true; area.disabled = true; state.textContent = "Saving...";
      api.autoFixAuthorSet(entries).then(function (res) {
        busy = false;
        if (failed(res)) {
          area.disabled = locked; save.disabled = locked;
          state.textContent = "Could not save trusted authors: " + reason(res); return;
        }
        show(res);
        toast("Trusted Auto-fix authors saved");
      }, function (e) {
        busy = false; area.disabled = locked; save.disabled = locked;
        state.textContent = "Could not save trusted authors: " + String(e);
      });
    });
    return { head: head, host: host, spec: spec };
  }

  // --- Code: text added to every new Code session's system prompt -----------
  // An editor whose empty state is upstream's behavior, like the trusted
  // authors above: nothing to switch on, clearing the text turns it off.
  function renderCodeInstructionsRow(panel) {
    var api = window.cdbExtra;
    if (!api || typeof api.codeInstructionsRead !== "function" || typeof api.codeInstructionsSet !== "function") return;
    var spec = {
      title: "Code session instructions",
      note: "Text added to the system prompt of every new Code session, after Anthropic's own and before " +
        "your organization's instructions. Empty by default, which leaves sessions as Anthropic ships them. " +
        "Applies live to the next new session; side chats do not get it.",
      keywords: "system prompt append custom instructions claude code session persona rules"
    };
    var head = el("div", "cdbx-sec-h");
    var host = el("div", "cdbx-list");
    var row = el("div", "cdbx-row");
    var main = el("div", "cdbx-row-main");
    main.appendChild(el("div", "cdbx-id", spec.title));
    main.appendChild(el("div", "cdbx-note", spec.note));
    var label = el("label", "cdbx-note", "Instructions for Claude in Code sessions");
    label.htmlFor = "cdbx-code-instructions";
    var area = el("textarea", "cdbx-area cdbx-area-tall");
    var editor = el("div", "cdbx-areawrap");
    editor.appendChild(area);
    area.id = label.htmlFor;
    area.rows = 6;
    area.maxLength = 500000;
    area.spellcheck = false;
    area.placeholder = "Answer in Portuguese. Run the tests before you say a change works.";
    area.disabled = true;
    var save = el("button", "cdbx-btn", "Save instructions");
    save.type = "button";
    save.disabled = true;
    var state = el("div", "cdbx-state", "Loading...");
    state.setAttribute("role", "status");
    state.setAttribute("aria-live", "polite");
    main.appendChild(state);
    row.appendChild(main);
    var aside = el("div", "cdbx-row-aside");
    row.appendChild(aside);
    var fold = makeCollapsible(row, aside, "cdbx-code-instructions-body", "Edit", "Hide");
    fold.body.appendChild(label); fold.body.appendChild(editor); fold.body.appendChild(save);
    host.appendChild(row); panel.appendChild(head); panel.appendChild(host);
    var busy = false, locked = true;
    function show(res) {
      if (failed(res) || typeof res.text !== "string") {
        state.textContent = "Unavailable: " + reason(res); return;
      }
      locked = !!res.lockedByJsonc;
      if (typeof res.max === "number" && res.max > 0) area.maxLength = res.max;
      area.value = res.text;
      area.disabled = locked; save.disabled = locked;
      var used = res.text.trim() ? res.text.length + " characters added to new Code sessions" : "off - sessions are Anthropic's";
      if (typeof res.max === "number") used += " (limit " + res.max + ")";
      state.textContent = (res.warning || used) +
        (locked ? " - set in claude-desktop-extra.jsonc; edit that file to change this" : "");
    }
    api.codeInstructionsRead().then(show, function (e) { state.textContent = "Unavailable: " + String(e); });
    save.addEventListener("click", function () {
      if (busy || locked) return;
      busy = true; save.disabled = true; area.disabled = true; state.textContent = "Saving...";
      api.codeInstructionsSet(area.value).then(function (res) {
        busy = false;
        if (failed(res)) {
          area.disabled = locked; save.disabled = locked;
          state.textContent = "Could not save the instructions: " + reason(res); return;
        }
        show(res);
        toast(res.text ? "Code session instructions saved" : "Code session instructions cleared");
      }, function (e) {
        busy = false; area.disabled = locked; save.disabled = locked;
        state.textContent = "Could not save the instructions: " + String(e);
      });
    });
    return { head: head, host: host, spec: spec };
  }

  // --- sessions: how much of a big Code session the app loads ---------------
  // Ours, opt-in, and the other kind of row from Files quick open: NOT live. The
  // limits are handed to Anthropic's session manager when it is constructed at
  // startup, so a saved change applies on the next start. The read response
  // carries what the RUNNING app was started with (activeNow / activeMainMiB /
  // activeSubagentMiB) next to the saved value, so describe() can say "after a
  // restart" for exactly as long as that is true, and stop saying it once the
  // app has been restarted. The numbers themselves stay hand-edited in the
  // .jsonc; this row only shows them.
  function renderTranscriptLimitsRow(panel) {
    return renderToggleRow(panel, {
      title: "Load large sessions in full",
      note: "Opens very large sessions in full instead of hiding their older part. It uses more memory and time on huge sessions; off keeps Anthropic's limits. Takes effect after a restart.",
      keywords: "too large to load in full 50 MiB 32 MiB 256 MiB 192 MiB subagents browser screenshots claude-desktop-extra.jsonc memory",
      ariaLabel: "load large Code sessions in full",
      read: "transcriptLimitsRead",
      write: "transcriptLimitsSet",
      lockFile: "claude-desktop-extra.jsonc",
      isOn: function (res) { return res.enabled === true; },
      describe: function (on, res) {
        // `on` is the switch as shown now; res.activeNow is what the running app
        // was started with - they differ for exactly as long as a restart is owed.
        var pending = on !== (res.activeNow === true) ||
          (on && (res.mainMiB !== res.activeMainMiB || res.subagentMiB !== res.activeSubagentMiB));
        var sizes = res.mainMiB + " MiB main, " + res.subagentMiB + " MiB subagents";
        if (on) return pending ? "on - " + sizes + " after a restart" : "on - up to " + sizes;
        return pending ? "off - Anthropic's limits after a restart" : "off - Anthropic's limits";
      },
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
  // of them pretends otherwise, and each row carries renderToggleRow's
  // "Restart now" while its flip is still owed.

  // What the native titlebar pref last read as, and the read response of each
  // row - kept because the cross-row override below outlives the moment
  // renderToggleRow hands a response over. null means "not known yet", which is
  // why describe() below stays neutral until it is: a state line must not claim
  // an override it has not seen.
  var windowNative = null;
  var windowControlsRes = null;
  var windowNativeRes = null;

  // "Is the native titlebar what the window gets?" - which is the saved value
  // OR a launcher flag forcing it, because a flag overrides the other row just
  // as thoroughly as the saved setting does. Only the other row's state line
  // asks this; the native switch itself keeps showing what is saved.
  function nativeInForce() {
    if (windowNativeRes && windowNativeRes.envForced === true) return true;
    return windowNative === true;
  }

  function renderWindowControlsRow(panel) {
    return renderToggleRow(panel, {
      title: "Hide window controls",
      note: "Opens the main window without frame, buttons or shadow, which removes the thin border some window managers (XFCE, i3, Awesome) leave. You minimize, maximize and close through your window manager; the native titlebar wins if both are on. Takes effect after a restart.",
      keywords: "frameless 4px border xfwm4 xfce i3 awesome overlay shadow Alt+F4 integrated titlebar",
      ariaLabel: "open the main window frameless, without window-control buttons or a shadow",
      read: "windowControlsRead",
      write: "windowControlsSet",
      lockFile: "claude-desktop-extra.jsonc",
      // Opt-in: only an explicit true is on, so a shape we do not understand
      // renders as off rather than claiming a feature that is not running.
      // Called once, with the read response - which linkWindowRows() needs
      // later than renderToggleRow keeps it, to rebuild this row's state line
      // (lock suffix included) when the native switch moves.
      isOn: function (res) { windowControlsRes = res; return res.enabled === true; },
      // Reads the response out of windowControlsRes rather than its own second
      // argument, because linkWindowRows() rebuilds this line from outside too
      // and both paths have to reach the same facts.
      describe: function (on) {
        // Precedence first: while the native titlebar is what the window gets -
        // saved on, or forced on for this run - nothing else about this row is
        // what the user got.
        if (nativeInForce()) {
          return on
            ? "on, but the native titlebar overrides it"
            : "off - overridden by the native titlebar";
        }
        // A launcher flag or env var decides this run whatever is saved, so the
        // line has to say both - the switch keeps showing the saved value.
        if (windowControlsRes && windowControlsRes.envForced === true) {
          return "on for this run by a launcher flag - saved: " + (on ? "on" : "off");
        }
        return on ? "on - no window buttons, no frame" : "off - window buttons, integrated titlebar";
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
  function renderWindowTransparencyRow(panel) {
    var wtRes = null;
    var slider = null;

    var row = renderToggleRow(panel, {
      title: "Transparent window",
      note: "Makes the main window and its pop-out windows see-through so your desktop, or the blur your compositor adds, shows through. It has no window buttons or shadow and needs the integrated titlebar. The switch takes effect after a restart; the Transparency slider applies live.",
      keywords: "Hyprland KWin blur compositor X11 black sidebar chat area Alt+F4 resize edge",
      ariaLabel: "make the main window transparent",
      read: "windowTransparencyRead",
      write: "windowTransparencySet",
      lockFile: "claude-desktop-extra.jsonc",
      isOn: function (res) {
        wtRes = res;
        if (slider) slider.load(res);
        return res.enabled === true;
      },
      describe: function (on, res) {
        if (res && res.envForced === true) {
          return "decided for this run by CLAUDE_WINDOW_TRANSPARENCY - saved: " + (on ? "on" : "off");
        }
        // The native titlebar won when this window was built, so `active` is
        // false and a restart alone would not apply it.
        if (on && res && res.nativeTitlebar === true) return "on - inactive while the native titlebar is on";
        var line = on ? "on - see-through main window" : "off - opaque window";
        if (res && typeof res.active === "boolean" && res.active !== on) line += " (restart to apply)";
        return line;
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
    if (!row) return row;

    var node = row.host.querySelector(".cdbx-row");
    var main = node && node.querySelector(".cdbx-row-main");
    if (main && typeof api.windowTransparencyLevelPreview === "function" &&
        typeof api.windowTransparencyLevelSet === "function") {
      slider = renderTransparencySlider(main);
      if (wtRes) slider.load(wtRes);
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
    var hint = el("div", "cdbx-state cdbx-range-hint", "");
    main.appendChild(hint);

    var res = null;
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
          : (r.levelLocked === true ? "Set by " + keyName + " in claude-desktop-extra.jsonc - edit that file to change this" : "");
        input.disabled = !!why;
        input.title = why;
        hint.textContent = why || idleHint();
      }
    };
  }

  // The mode that hands the whole titlebar back to the window manager. It wins
  // over the row above, which is why its own describe() says nothing about what
  // happens when it is off - that is the other row's line to write.
  function renderNativeTitlebarRow(panel) {
    return renderToggleRow(panel, {
      title: "Native titlebar",
      note: "Uses your system's own window frame and titlebar instead of the app's. It adds a second bar above the app's header and wins over \"Hide window controls\". Takes effect after a restart.",
      keywords: "integrated titlebar xfwm4 xfce i3 awesome 4px border frameless window manager right-click menu",
      ariaLabel: "use the system window frame instead of this app's integrated titlebar",
      read: "nativeTitlebarRead",
      write: "nativeTitlebarSet",
      lockFile: "claude-desktop-extra.jsonc",
      // Opt-in, and the value the row above reports its override from - so it is
      // recorded here, where it is first known, rather than read back out of the
      // DOM. The whole response is kept for nativeInForce()'s envForced half.
      isOn: function (res) {
        windowNativeRes = res;
        windowNative = res.enabled === true;
        return windowNative;
      },
      describe: function (on) {
        if (windowNativeRes && windowNativeRes.envForced === true) {
          return "on for this run by a launcher flag - saved: " + (on ? "on" : "off");
        }
        return on ? "on - system window frame" : "off - the titlebar is this app's own";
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

  // The "Restart now" button of every restart row (renderToggleRow's
  // restartOwed slot): app.relaunch() through the bridge, and the button back
  // with a toast when that fails.
  function restartButton() {
    var restart = el("button", "cdbx-btn", "Restart now");
    restart.type = "button";
    restart.title = "Relaunches the app directly, skipping your desktop launcher's systemd scope " +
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

  // The cross-row wiring for the Window group. renderToggleRow renders each row
  // on its own and only ever rewrites its OWN state line, so the one thing these
  // two rows cannot say alone - the override - is done from the outside, on the
  // nodes it hands back. windowNative is filled in by the native row's isOn (and by
  //     our own read below, in case that row is missing), so describe() can
  //     speak to it; every later move of the native switch - which
  //     renderToggleRow only sets after a write succeeds - is picked up and the
  //     other line rewritten. While native wins, the overridden switch is
  //     disabled, because flipping it would write a pref that changes nothing
  //     about the window you get.
  // Nothing here writes a pref: the three modes are resolved by the window
  // patch, this only reports it. A browser without MutationObserver gets the
  // one-shot version: correct on load, stale only after a flip.
  function linkWindowRows(rows) {
    var native = null;
    var controls = null;
    rows.forEach(function (row) {
      if (row.spec.read === "nativeTitlebarRead") native = row;
      if (row.spec.read === "windowControlsRead") controls = row;
    });

    var toggle = controls ? controls.host.querySelector(".cdbx-switch") : null;
    var stateLine = controls ? controls.host.querySelector(".cdbx-state") : null;
    var nativeToggle = native ? native.host.querySelector(".cdbx-switch") : null;
    if (!toggle) return;

    function syncOverride() {
      // Not known yet, or this row's own read has not landed / has failed -
      // in either case its line is not ours to rewrite.
      if (!toggle || !stateLine || windowNative === null) return;
      var text = stateLine.textContent || "";
      if (text === "Loading..." || text.indexOf("Unavailable") === 0) return;

      var locked = !!(windowControlsRes && windowControlsRes.lockedByJsonc);
      var on = toggle.getAttribute("aria-checked") === "true";
      // describe() takes its facts from windowControlsRes, so the rebuild here
      // says exactly what the row's own read path would have said.
      var want = controls.spec.describe(on) +
        (locked ? " - set in " + controls.spec.lockFile : "");
      if (stateLine.textContent !== want) stateLine.textContent = want;

      // Assign only on a real change: this row's own switch is observed below,
      // and rewriting an attribute with the value it already has would notify
      // us right back.
      //
      // Disabled for a SAVED native titlebar, not for a forced one. A saved
      // native is something the user can undo right here, so blocking a write
      // that would change nothing is a kindness; a launcher flag is not, and
      // taking the switch away then would leave no way to set the saved value
      // up for a launch without the flag. The state line tells the truth in
      // both cases regardless.
      var off = windowNative === true || locked;
      if (toggle.disabled !== off) toggle.disabled = off;
      var title = windowNative === true
        ? "The native titlebar is on, and it wins over this"
        : (locked ? "Edit " + controls.spec.lockFile + " to change this" : "");
      if (toggle.title !== title) toggle.title = title;
    }

    // The native row may be absent on a partially updated install (older
    // preload, newer page) - then this read is the only source for the
    // override. It never overwrites what the row's own isOn already
    // established, so with the row present it cannot race it.
    if (api && typeof api.nativeTitlebarRead === "function") {
      api.nativeTitlebarRead().then(function (res) {
        if (!failed(res) && windowNativeRes === null) {
          windowNativeRes = res;
          windowNative = res.enabled === true;
        }
        syncOverride();
      }, function () {});
    }

    if (typeof MutationObserver !== "function") return;
    var observer = new MutationObserver(function (records) {
      // aria-checked on the native switch is a value renderToggleRow writes
      // only from its read or after a write it saw succeed, so every record on
      // it is committed truth - and the ONLY way this page hears about a flip,
      // since isOn() runs once per row.
      for (var i = 0; i < records.length; i++) {
        if (nativeToggle && records[i].target === nativeToggle) {
          windowNative = nativeToggle.getAttribute("aria-checked") === "true";
        }
      }
      syncOverride();
    });
    // The native switch: its read filling in, and every successful flip after.
    if (nativeToggle) {
      observer.observe(nativeToggle, { attributes: true, attributeFilter: ["aria-checked"] });
    }
    // And the other one, so its late read - which enables the switch and writes
    // the line itself - does not undo the override.
    if (toggle) {
      observer.observe(toggle, { attributes: true, attributeFilter: ["aria-checked", "disabled"] });
    }
  }

  // --- tray: always the white glyph -----------------------------------------
  // Off by default, which keeps upstream's own choice. Linux only, like the
  // whole Community panel (not in WINDOWS_NAV).
  function renderTrayIconRow(panel) {
    return renderToggleRow(panel, {
      title: "Always use the white tray icon",
      note: "Keeps the tray icon white instead of following the theme. Off follows the theme like the stock app. Applies live.",
      keywords: "tray glyph dark light panel color scheme black icon GNOME",
      ariaLabel: "always show the white tray icon",
      read: "trayIconRead",
      write: "trayIconSet",
      lockFile: "claude-desktop-extra.jsonc",
      // Opt-in: only an explicit true is on.
      isOn: function (res) { return res.enabled === true; },
      describe: function (on) {
        return on ? "on - always the white icon" : "off - follows the theme";
      },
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
  function renderAutoArchiveGraceRow(panel) {
    var api = window.cdbExtra;
    if (!api || typeof api.autoArchiveGraceRead !== "function" || typeof api.autoArchiveGraceSet !== "function") return;
    var spec = { title: "Auto-archive delay after a PR merges or closes",
      note: "Waits a chosen time after a PR merges or closes before its Code session is archived. Only used " +
        "while PR auto-archive is on; the Code session also shows the time left and a Keep this " +
        "session button. Applies live.",
      keywords: "grace native sweep 5 minutes safety checks inactivity rule recalculates disabling cancels persists restarts" };
    var head = el("div", "cdbx-sec-h");
    var host = el("div", "cdbx-list"), row = el("div", "cdbx-row"), main = el("div", "cdbx-row-main");
    main.appendChild(el("div", "cdbx-id", spec.title)); main.appendChild(el("div", "cdbx-note", spec.note));
    var label = el("label", "cdbx-note", "Delay after merged or closed PR confirmation");
    label.htmlFor = "cdbx-archive-grace-preset";
    var select = el("select", "cdbx-select"); select.id = label.htmlFor;
    [["0", "Immediately (default)"], ["5", "5 minutes"], ["15", "15 minutes"], ["30", "30 minutes"],
      ["60", "1 hour"], ["custom", "Custom minutes"]].forEach(function (pair) {
      var option = el("option", "", pair[1]); option.value = pair[0]; select.appendChild(option);
    });
    var customLabel = el("label", "cdbx-note", "Custom delay (1-10080 whole minutes)");
    customLabel.htmlFor = "cdbx-archive-grace-custom";
    var custom = el("input", "cdbx-input"); custom.id = customLabel.htmlFor;
    custom.type = "number"; custom.min = "1"; custom.max = "10080"; custom.step = "1";
    var save = el("button", "cdbx-btn", "Save archive delay"); save.type = "button";
    var state = el("div", "cdbx-state", "Loading..."); state.setAttribute("role", "status"); state.setAttribute("aria-live", "polite");
    var busy = false, locked = true;
    function controls() {
      var isCustom = select.value === "custom";
      custom.hidden = customLabel.hidden = !isCustom;
      select.disabled = save.disabled = busy || locked; custom.disabled = busy || locked || !isCustom;
    }
    function show(res) {
      if (failed(res)) { state.textContent = "Unavailable: " + reason(res); controls(); return; }
      locked = !!res.lockedByJsonc;
      select.value = [0, 5, 15, 30, 60].indexOf(res.minutes) >= 0 ? String(res.minutes) : "custom";
      custom.value = String(res.minutes || 1); controls();
      state.textContent = (res.warning ? res.warning + ". " : "") +
        (res.minutes ? res.minutes + " minutes after confirmation" : "Immediate (native behavior)") +
        (locked ? " - set in claude-desktop-extra.jsonc; edit that file to change this" : " - applies live");
    }
    select.addEventListener("change", controls);
    save.addEventListener("click", function () {
      if (busy || locked) return;
      var minutes = select.value === "custom" ? Number(custom.value) : Number(select.value);
      if (!Number.isInteger(minutes) || minutes < (select.value === "custom" ? 1 : 0) || minutes > 10080) {
        state.textContent = "Enter a whole number from 1 to 10080 minutes."; custom.focus(); return;
      }
      busy = true; controls(); state.textContent = "Saving...";
      api.autoArchiveGraceSet(minutes).then(function (res) {
        busy = false;
        if (failed(res)) { controls(); state.textContent = "Could not save delay: " + reason(res); return; }
        show(res); toast("Archive delay saved");
      }, function (error) { busy = false; controls(); state.textContent = "Could not save delay: " + String(error); });
    });
    [label, select, customLabel, custom, save, state].forEach(function (node) { main.appendChild(node); });
    row.appendChild(main); host.appendChild(row); panel.appendChild(head); panel.appendChild(host); controls();
    api.autoArchiveGraceRead().then(show, function (error) { state.textContent = "Unavailable: " + String(error); });
    return { head: head, host: host, spec: spec };
  }

  // --- Code: Auto-fix notices (ready to merge, comments after merge) -------
  // Off by default. Main side: cdb-autofix-merge-ready:* in
  // js/extra_settings_main.js; the wrappers in
  // patches/community/add_feature_autofix_merge_ready.nim and
  // add_feature_autofix_post_merge.nim read it on every sweep, so it applies live.
  function renderAutoFixMergeReadyRow(panel) {
    return renderToggleRow(panel, {
      title: "Auto-fix notices: ready to merge, comments after merge",
      note: "Tells the Code session when a PR with Auto-fix on is ready to merge, and passes on new comments after it merges. Claude only reports them and waits for you - it never merges. Costs one GitHub read per Auto-fix PR and one model turn per notice. Applies live.",
      keywords: "checks green reviews done conflicts owners members collaborators bots quoted informational 7 days auto-merge replies sweep",
      ariaLabel: "Auto-fix notices: ready to merge, comments after merge",
      read: "autoFixMergeReadyRead",
      write: "autoFixMergeReadySet",
      lockFile: "claude-desktop-extra.jsonc",
      // Opt-in: only an explicit true is on.
      isOn: function (res) { return res.enabled === true; },
      describe: function (on) {
        return on
          ? "on - ready-to-merge and post-merge comment notices for Auto-fix PRs"
          : "off - Auto-fix as shipped";
      },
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
  // One setting, two views: the same row on Community Features (its own
  // "Computer Use" group) and on the Computer Use page under Options (cuPage).
  // Both read and write cdb-cu-esc:* and each page reads it
  // afresh every time it is drawn, so a flip on one shows on the other.
  function renderCuEscapeAbortCuRow(panel) { return renderCuEscapeAbortRow(panel, true); }
  function renderCuEscapeAbortRow(panel, cuPage) {
    return renderToggleRow(panel, {
      // On the Computer Use page: under the Options heading renderCu draws.
      section: cuPage ? "Options" : void 0,
      sharedSection: !!cuPage,
      title: "Escape stops Computer Use",
      note: "Press Escape anywhere to stop Computer Use while Claude is working. X11, and Hyprland 0.55 and " +
        "newer: Escape still reaches your apps. KDE Plasma (Wayland): while Claude is working Escape only " +
        "stops Computer Use - it does not close Overview, menus or the launcher, cancel a window move or reach " +
        "the app (Alt+Tab and the lock screen work as usual); if another global shortcut already uses Escape, " +
        "the stop key is not enabled. sway: Escape still reaches your apps, unless the sway configuration has " +
        "seat * keyboard_grouping none (then it is taken while Claude is working); an Escape binding in sway's default mode keeps the stop key off. GNOME and other desktops: not available - use Stop " +
        "sharing or Stop. Off keeps Anthropic's behavior (on X11 Escape stops Computer Use and is taken while " +
        "Claude is working; elsewhere only Escape in Claude's own window). Applies live, from the next Computer Use task.",
      keywords: "abort cancel keyboard shortcut kglobalaccel xinput hyprland sway kde x11 wayland",
      ariaLabel: "Escape stops Computer Use",
      read: "cuEscRead",
      write: "cuEscSet",
      lockFile: "claude-desktop-extra.jsonc",
      // The downstream Windows build carries this page; its main side answers
      // "Linux only" and the row must not appear there.
      hideIf: function (res) { return failed(res) && /Linux only/.test(reason(res)); },
      // Opt-in: only an explicit true is on.
      isOn: function (res) { return res.enabled === true; },
      describe: function (on) {
        return on ? "on - Escape stops Computer Use on supported desktops" : "off - Anthropic's Escape handling";
      },
      writeArg: function (next) { return next; },
      toast: function (next) {
        return next
          ? "Escape stops Computer Use from the next task"
          : "Escape handling is back to Anthropic's behavior";
      },
      errorPrefix: "Could not change the setting: "
    });
  }

  // --- Code: Jira issue tracker ---------------------------------------------
  // Off by default. Every channel (cdb-jira-pref:*) belongs to
  // patches/community/add_feature_jira_tracker.nim; the token is write-only.
  function renderJiraTrackerRow(panel) {
    if (!api || typeof api.jiraPrefRead !== "function" || typeof api.jiraPrefSet !== "function" ||
        typeof api.jiraPrefTest !== "function") return;
    var row = renderToggleRow(panel, {
      title: "Jira issue tracker",
      note: "Adds a Jira row to the sidebar (or press Ctrl+Shift+J): your Jira Cloud tickets as a list, status changes, and Send to agent, which starts a Code session in a folder you pick with the ticket in its first message. Needs your Jira Cloud site, Atlassian email and an API token, stored encrypted by the system keyring for this profile. Applies live.",
      keywords: "jira atlassian ticket issue jql transition status board agent api token keyring sidebar ctrl+shift+j",
      ariaLabel: "show the Jira issue tracker",
      read: "jiraPrefRead",
      write: "jiraPrefSet",
      lockFile: "claude-desktop-extra.jsonc",
      isOn: function (res) { return res.enabled === true; },
      describe: function (on) { return on ? "on - Jira row in the sidebar and Ctrl+Shift+J" : "off - no Jira row and no Jira requests"; },
      writeArg: function (next) { return { enabled: next }; },
      toast: function (next) { return next ? "Jira tracker on" : "Jira tracker off"; },
      errorPrefix: "Could not change the Jira setting: "
    });
    var main = row && row.host.querySelector(".cdbx-row-main");
    if (!main) return row;
    function input(type, max) {
      var i = el("input", "cdbx-input");
      i.type = type; i.maxLength = max; i.spellcheck = false;
      i.autocomplete = type === "password" ? "new-password" : "off";
      return i;
    }
    function field(id, label, control, wide) {
      var box = el("div", "cdbx-jira-field" + (wide ? " cdbx-jira-wide" : ""));
      var l = el("label", "cdbx-note", label);
      l.htmlFor = id; control.id = id;
      box.appendChild(l); box.appendChild(control);
      return box;
    }
    function btn(text) { var b = el("button", "cdbx-btn", text); b.type = "button"; return b; }
    var site = input("url", 300), email = input("email", 254), token = input("password", 600);
    site.placeholder = "https://your-team.atlassian.net";
    var template = el("textarea", "cdbx-area");
    template.rows = 12; template.maxLength = 10000; template.spellcheck = false;
    var save = btn("Save site, email and token"), forget = btn("Forget token"), test = btn("Test connection");
    var saveTpl = btn("Save template"), resetTpl = btn("Reset template");
    var state = el("div", "cdbx-state", "Loading...");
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
    var rowNode = row.host.querySelector(".cdbx-row");
    var aside = rowNode && rowNode.querySelector(".cdbx-row-aside");
    var fold = makeCollapsible(rowNode, aside, "cdbx-jira-config", "Configure", "Hide");
    (fold ? fold.body : main).appendChild(form);
    var busy = false, last = null;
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
    var toggle = row.host.querySelector(".cdbx-switch");
    if (toggle) toggle.addEventListener("click", function () {
      if (fold && toggle.getAttribute("aria-checked") !== "true" && (!last || !last.site || !last.tokenSet)) {
        fold.setOpen(true);
      }
      setTimeout(function () { api.jiraPrefRead().then(show, function () {}); }, 300);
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
  function renderSessionStartAlwaysAllowRow(panel) {
    var row = renderToggleRow(panel, {
      title: "Native dialog with 'Allow always' for starting other sessions",
      note: "Asks with a system dialog (Deny, Allow once, Allow always) when Claude wants to start another Code session. Off (the default) keeps Anthropic's in-chat card, and turning it off forgets every remembered approval. Applies live.",
      keywords: "native dialog asking project displayed local destination different folder asks separately permission mode nothing inside host environment preset cloud hidden minimized",
      ariaLabel: "use a native dialog with Allow always for starting other sessions",
      read: "sessionStartAlwaysAllowRead",
      write: "sessionStartAlwaysAllowSet",
      lockFile: "claude-desktop-extra.jsonc",
      // Opt-in: only an explicit true is on.
      isOn: function (res) { return res.enabled === true; },
      describe: function (on) {
        return on ? "on - native dialog with Allow always" : "off - Anthropic's in-chat card";
      },
      writeArg: function (next) { return next; },
      toast: function (next) {
        return next
          ? "Starting other sessions now asks in a native dialog"
          : "Starting other sessions asks in the chat again; remembered approvals were forgotten";
      },
      errorPrefix: "Could not change the setting: "
    });
    if (!row || typeof api.sessionStartAlwaysAllowForget !== "function") return row;
    var rowNode = row.host.querySelector(".cdbx-row");
    var main = rowNode && rowNode.querySelector(".cdbx-row-main");
    var aside = rowNode && rowNode.querySelector(".cdbx-row-aside");
    if (!main || !aside) return row;
    var count = el("div", "cdbx-note", "");
    count.setAttribute("role", "status");
    main.appendChild(count);
    var forget = el("button", "cdbx-btn", "Forget remembered approvals");
    forget.type = "button";
    forget.disabled = true;
    aside.insertBefore(forget, aside.firstChild);
    function show(res) {
      if (failed(res)) { count.textContent = ""; forget.disabled = true; return; }
      var n = typeof res.grants === "number" ? res.grants : 0;
      count.textContent = n === 0 ? "No remembered approvals."
        : n === 1 ? "1 project/destination approval remembered." : n + " project/destination approvals remembered.";
      forget.disabled = n === 0;
    }
    function refresh() { api.sessionStartAlwaysAllowRead().then(show, function () { show({ ok: false }); }); }
    refresh();
    // The switch's own click handler writes; re-read the count after it settles.
    var toggle = aside.querySelector(".cdbx-switch");
    if (toggle) toggle.addEventListener("click", function () { setTimeout(refresh, 300); });
    forget.addEventListener("click", function () {
      forget.disabled = true;
      api.sessionStartAlwaysAllowForget().then(function (res) {
        if (failed(res)) { toast("Could not forget the approvals: " + reason(res), true); refresh(); return; }
        show(res);
        toast("Remembered session-start approvals forgotten");
      }, function (err) {
        toast("Could not forget the approvals: " + (err && err.message ? err.message : String(err)), true);
        refresh();
      });
    });
    return row;
  }

  // --- Computer Use: ask before controlling an app --------------------------
  // On by default (main answers enabled unless the key is false). Main side:
  // cdb-cu-ask:* in js/extra_settings_main.js; the tool side js/cu_consent.js.
  function renderCuAskRow(panel) {
    return renderToggleRow(panel, {
      section: "Options",
      title: "Ask before Computer Use controls an app",
      // Under the Options heading renderCu draws.
      sharedSection: true,
      note: "Claude names the apps it wants to use and you approve them in a card in the chat. Approved " +
        "apps get full control (clicks and typing); clicks and typing on other apps are refused. Where this " +
        "desktop can filter screenshots they show only the approved apps - the status above says what this " +
        "session does. Off: every app can be controlled without asking. On KDE Plasma (Wayland) Claude always asks.",
      ariaLabel: "ask before Computer Use controls an app",
      read: "cuAskRead",
      write: "cuAskSet",
      lockFile: "claude-desktop-extra.jsonc",
      // The downstream Windows build carries this page; its main side answers
      // "Linux only" and the row must not appear there.
      hideIf: function (res) { return failed(res) && /Linux only/.test(reason(res)); },
      isOn: function (res) { return res.enabled === true; },
      describe: function (on) {
        return on ? "on - Claude asks which apps it may control" : "off - every app can be controlled without asking";
      },
      writeArg: function (next) { return next; },
      toast: function (next) {
        return next
          ? "Computer Use asks before it controls an app"
          : "Computer Use controls apps without asking";
      },
      errorPrefix: "Could not change the setting: "
    });
  }

  // --- Computer Use: read app controls through accessibility (#306) --------
  function renderCuAxRow(panel) {
    return renderToggleRow(panel, {
      section: "Options",
      title: "Computer Use: read app controls (accessibility)",
      // Under the Options heading renderCu draws.
      sharedSection: true,
      badge: "Experimental",
      note: "Lets Claude find and press buttons and fill fields through the desktop accessibility " +
        "service instead of only screenshots. Works best with GTK, Qt, Firefox and LibreOffice apps; " +
        "Electron and Chromium apps usually expose nothing. Turns the desktop accessibility service on " +
        "during Computer Use sessions and restores it afterwards. Applies to new Computer Use sessions.",
      ariaLabel: "let Computer Use read app controls through the accessibility service",
      read: "cuAxRead",
      write: "cuAxSet",
      lockFile: "claude-desktop-extra.jsonc",
      // The downstream Windows build carries this page; its main side answers
      // "Linux only" and the row must not appear there.
      hideIf: function (res) { return failed(res) && /Linux only/.test(reason(res)); },
      isOn: function (res) { return res.enabled === true; },
      describe: function (on) {
        return on ? "on - for new Computer Use sessions" : "off - screenshots only";
      },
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
  function renderThemePickerRow(panel) {
    return renderToggleRow(panel, {
      title: "Theme picker",
      note: "Press Ctrl+Shift+T to open a searchable gallery of themes and apply one with a click. While this is on, the shortcut opens the gallery instead of Anthropic's \"Reopen Closed Session\", which stays in the File menu on the Code tab. Applies live.",
      keywords: "shortcut hotkey gallery card palette",
      ariaLabel: "open the theme gallery with Ctrl+Shift+T",
      read: "pickerRead",
      write: "pickerSet",
      lockFile: "claude-desktop-extra.jsonc",
      isOn: function (res) { return res.enabled !== false; },
      describe: function (on) {
        return on ? "on - Ctrl+Shift+T opens the gallery" : "off - Ctrl+Shift+T is left to Claude";
      },
      writeArg: function (next) { return next; },
      toast: function (next) {
        return next
          ? "Theme picker on - Ctrl+Shift+T opens the gallery"
          : "Theme picker off - Ctrl+Shift+T is left to Claude";
      },
      errorPrefix: "Could not change the theme picker: "
    });
  }

  function renderCustomShortcutsRow(panel) {
    return renderToggleRow(panel, {
      title: "Custom shortcuts",
      note: "Assign custom keyboard shortcuts for Voice mode, New voice chat, Read Aloud, Send now on queued messages, Cancel Quick write, and Stop Computer Use. Configure bindings in Settings > Extra > Custom Shortcuts. Off and unbound by default; applies live.",
      links: [{ text: "Settings > Extra > Custom Shortcuts", kind: "shortcuts" }],
      keywords: "hotkey keybind voice mode speech tts read aloud dictate send now queue queued cancel quick write stop computer use escape shortcut",
      ariaLabel: "enable custom keyboard shortcuts",
      read: "customShortcutsRead",
      write: "customShortcutsSet",
      lockFile: "claude-desktop-extra.jsonc",
      isOn: function (res) { return res.enabled === true; },
      describe: function (on, res) {
        var bound = res && typeof res.boundCount === "number" ? res.boundCount : 0;
        if (!bound) {
          return on
            ? "on - no shortcut keys assigned yet (Settings > Extra > Custom Shortcuts)"
            : "off - no shortcut keys assigned yet (Settings > Extra > Custom Shortcuts)";
        }
        var what = bound + " shortcut" + (bound === 1 ? "" : "s") + " assigned";
        return on ? "on - " + what : "off - " + what;
      },
      writeArg: function (next) { return next; },
      toast: function (next) {
        return next
          ? "Custom shortcuts on - configured keys are active now"
          : "Custom shortcuts off - configured keys stay saved but inactive";
      },
      errorPrefix: "Could not change custom shortcuts: "
    });
  }

  // --- the theme overlay row ------------------------------------------------
  // `themeOverlay` merges one theme's tokens over whatever theme is active; the
  // matugen/pywal recipes drive it. Without this row the grid shows the picked
  // theme as active while something else recolors the app and the only way out
  // is the config file. Active: name + Turn off. Inactive with candidates
  // (user/generator themes, hidden ones first): a select + Apply. Inactive with
  // nothing to pick: no row. The bridge half is newer than the page's first
  // release, so a preload without the three calls means no row, not an error.
  function renderOverlayRow(panel, before, onChange) {
    if (!api || typeof api.themesOverlay !== "function" ||
        typeof api.themesOverlays !== "function" || typeof api.themesSetOverlay !== "function") return;

    var head = el("div", "cdbx-sec-h cdbx-hide");
    head.appendChild(el("span", "cdbx-sec-t", "Overlay"));
    var host = el("div", "cdbx-list cdbx-hide");
    panel.insertBefore(head, before);
    panel.insertBefore(host, before);

    var state = { overlay: null, entries: [] };

    function labelOf(name) {
      for (var i = 0; i < state.entries.length; i++) {
        if (state.entries[i].name === name) return state.entries[i].displayName || name;
      }
      return name;
    }

    function fetchState() {
      return Promise.all([api.themesOverlay(), api.themesOverlays()]).then(function (res) {
        var o = res[0], l = res[1];
        state.overlay = (!failed(o) && o.overlay) ? String(o.overlay) : null;
        state.entries = (!failed(l) && Array.isArray(l.entries)) ? l.entries : [];
      }, function () {
        state.overlay = null;
        state.entries = [];
      });
    }

    function draw() {
      clear(host);
      var show = !!state.overlay || state.entries.length > 0;
      head.classList.toggle("cdbx-hide", !show);
      host.classList.toggle("cdbx-hide", !show);
      if (onChange) onChange(state.overlay, state.overlay ? labelOf(state.overlay) : "");
      if (!show) return;

      var node = el("div", "cdbx-row cdbx-overlay-row");
      var main = el("div", "cdbx-row-main");
      var aside = el("div", "cdbx-row-aside");
      node.appendChild(main);
      node.appendChild(aside);
      host.appendChild(node);

      function busy(on) {
        var controls = aside.querySelectorAll("button,select");
        for (var i = 0; i < controls.length; i++) controls[i].disabled = on;
      }
      function set(name) {
        busy(true);
        api.themesSetOverlay(name).then(function (r) {
          if (failed(r)) {
            busy(false);
            toast("Could not change the overlay: " + reason(r), true);
            return;
          }
          fetchState().then(function () {
            draw();
            var where = r.saved || "the config file";
            toast(state.overlay ? "Overlay " + labelOf(state.overlay) + " on - saved to " + where
                                : "Overlay off - saved to " + where);
          });
        }, function (err) {
          busy(false);
          toast("Could not change the overlay: " + (err && err.message ? err.message : String(err)), true);
        });
      }

      if (state.overlay) {
        main.appendChild(el("div", "cdbx-id", "Overlay: " + labelOf(state.overlay)));
        main.appendChild(el("div", "cdbx-note",
          "Merges its colors over every theme you pick, so the active theme below is not quite what is on screen."));
        main.appendChild(el("div", "cdbx-state", "set as themeOverlay in the config file"));
        var off = el("button", "cdbx-btn", "Turn off");
        off.type = "button";
        off.addEventListener("click", function () { set(""); });
        aside.appendChild(off);
        return;
      }

      main.appendChild(el("div", "cdbx-id", "Overlay"));
      main.appendChild(el("div", "cdbx-note",
        "Merge a generated theme's colors over whatever theme you pick - the way a wallpaper-driven " +
        "palette (matugen, pywal, wallust) follows the theme you like."));
      main.appendChild(el("div", "cdbx-state", "off"));
      var select = el("select", "cdbx-select");
      select.setAttribute("aria-label", "theme to merge over the active theme");
      var none = el("option", null, "none");
      none.value = "";
      select.appendChild(none);
      state.entries.forEach(function (e) {
        var opt = el("option", null, e.displayName || e.name);
        opt.value = e.name;
        select.appendChild(opt);
      });
      var go = el("button", "cdbx-btn", "Apply");
      go.type = "button";
      go.disabled = true;
      select.addEventListener("change", function () { go.disabled = !select.value; });
      go.addEventListener("click", function () { if (select.value) set(select.value); });
      aside.appendChild(select);
      aside.appendChild(go);
    }

    fetchState().then(draw);
  }

  // --- the theme backdrop row -----------------------------------------------
  // `activeBackdrop` chooses the animated SVG backdrop + frosted glass behind
  // Chat, Cowork and Code: "" (follow active theme's paired scene), "off"
  // (solid surfaces), or any scene id from the 27-scene library.
  function renderBackdropRow(panel, before) {
    if (!api || typeof api.themesBackdrop !== "function" ||
        typeof api.themesBackdrops !== "function" || typeof api.themesSetBackdrop !== "function") return null;

    var head = el("div", "cdbx-sec-h cdbx-hide");
    head.appendChild(el("span", "cdbx-sec-t", "Backdrop"));
    var host = el("div", "cdbx-list cdbx-hide");
    panel.insertBefore(head, before);
    panel.insertBefore(host, before);

    var state = { backdrop: "", effective: null, entries: [] };

    function entryOf(id) {
      for (var i = 0; i < state.entries.length; i++) {
        if (state.entries[i].id === id) return state.entries[i];
      }
      return null;
    }

    function fetchState() {
      return Promise.all([api.themesBackdrop(), api.themesBackdrops()]).then(function (res) {
        var b = res[0], l = res[1];
        state.backdrop = (!failed(b) && typeof b.backdrop === "string") ? b.backdrop : "";
        state.effective = (!failed(b) && b.effective) ? String(b.effective) : null;
        state.entries = (!failed(l) && Array.isArray(l.entries)) ? l.entries : [];
      }, function () {
        state.backdrop = "";
        state.effective = null;
        state.entries = [];
      });
    }

    function draw() {
      clear(host);
      var show = state.entries.length > 0;
      head.classList.toggle("cdbx-hide", !show);
      host.classList.toggle("cdbx-hide", !show);
      if (!show) return;

      var node = el("div", "cdbx-row cdbx-backdrop-row");
      var main = el("div", "cdbx-row-main");
      var aside = el("div", "cdbx-row-aside");
      node.appendChild(main);
      node.appendChild(aside);
      host.appendChild(node);

      var eff = state.effective ? entryOf(state.effective) : null;
      var titleText = state.backdrop === "off"
        ? "Animated backdrop: Off"
        : state.backdrop
          ? "Animated backdrop: " + ((eff && eff.displayName) || state.backdrop)
          : "Animated backdrop" + (eff ? " (" + eff.displayName + ")" : "");
      main.appendChild(el("div", "cdbx-id", titleText));
      main.appendChild(el("div", "cdbx-note",
        eff && eff.blurb
          ? eff.blurb + " — animated SVG backdrop and frosted glass across Chat, Cowork and Code."
          : "Animated SVG backdrop and frosted glass behind Chat, Cowork and Code. Follow the active theme's paired scene, pick any scene over your current palette, or turn backdrops off for solid surfaces."));
      var stateDesc = state.backdrop === "off"
        ? "off - solid surfaces"
        : state.backdrop
          ? "pinned to " + ((eff && eff.displayName) || state.backdrop)
          : (eff ? "following active theme (" + eff.displayName + ")" : "following active theme (no scene paired)");
      main.appendChild(el("div", "cdbx-state", stateDesc));

      var select = el("select", "cdbx-select");
      select.setAttribute("aria-label", "animated backdrop scene");
      var follow = el("option", null, "Follow theme");
      follow.value = "";
      select.appendChild(follow);
      var off = el("option", null, "Off (solid surfaces)");
      off.value = "off";
      select.appendChild(off);

      var linuxGroup = el("optgroup");
      linuxGroup.label = "Linux Scenes";
      var scenesGroup = el("optgroup");
      scenesGroup.label = "Animated Scenes";
      var gamingGroup = el("optgroup");
      gamingGroup.label = "Gaming Scenes";
      state.entries.forEach(function (e) {
        var opt = el("option", null, e.displayName || e.id);
        opt.value = e.id;
        if (e.category === "linux") linuxGroup.appendChild(opt);
        else if (e.category === "gaming") gamingGroup.appendChild(opt);
        else scenesGroup.appendChild(opt);
      });
      if (linuxGroup.children.length) select.appendChild(linuxGroup);
      if (scenesGroup.children.length) select.appendChild(scenesGroup);
      if (gamingGroup.children.length) select.appendChild(gamingGroup);
      select.value = state.backdrop || "";

      select.addEventListener("change", function () {
        var val = select.value;
        select.disabled = true;
        api.themesSetBackdrop(val).then(function (r) {
          if (failed(r)) {
            select.disabled = false;
            toast("Could not change the backdrop: " + reason(r), true);
            return;
          }
          fetchState().then(function () {
            draw();
            var where = r.saved || "the config file";
            var chosen = state.effective ? entryOf(state.effective) : null;
            var msg = state.backdrop === "off"
              ? "Backdrop off - saved to " + where
              : state.backdrop
                ? "Backdrop " + ((chosen && chosen.displayName) || state.backdrop) + " - saved to " + where
                : "Backdrop follows theme - saved to " + where;
            toast(msg);
          });
        }, function (err) {
          select.disabled = false;
          toast("Could not change the backdrop: " + (err && err.message ? err.message : String(err)), true);
        });
      });
      aside.appendChild(select);
    }

    fetchState().then(draw);
    return { refresh: function () { fetchState().then(draw); } };
  }

  function renderTransparentChatComposerRow(panel) {
    return renderToggleRow(panel, {
      section: "Message input appearance",
      title: "Frosted message input",
      note: "Replace the solid strip with a rounded frosted input panel. Applies live, with themes on or off. Approval cards keep their backgrounds. Scrolling text may show behind surrounding controls.",
      keywords: "composer chat bar blur glass translucent footer strip",
      ariaLabel: "Frosted message input",
      read: "transparentChatComposerRead", write: "transparentChatComposerSet",
      hideIf: function (res) { return failed(res) && /Linux only/.test(reason(res)); },
      isOn: function (r) { return r.enabled === true; },
      writeArg: function (on) { return on; },
      describe: function (on) { return on ? "on - rounded frosted input panel" : "off - original message input appearance"; },
      lockFile: "claude-desktop-extra.jsonc",
      errorPrefix: "Could not change message input appearance: ",
      toast: function (on) { return on ? "Frosted message input enabled" : "Original message input appearance restored"; }
    });
  }

  function renderFrostedReplyFieldRow(panel) {
    return renderToggleRow(panel, {
      section: "Message input appearance",
      sharedSection: true,
      title: "Frost only the input field",
      note: "Keep frost inside the rounded input field instead of the larger panel. Requires Frosted message input. Applies live; off uses the rounded outer panel.",
      keywords: "composer chat bar blur glass translucent footer strip",
      ariaLabel: "Frost only the input field",
      read: "frostedReplyFieldRead", write: "frostedReplyFieldSet",
      hideIf: function (res) { return failed(res) && /Linux only/.test(reason(res)); },
      isOn: function (r) { return r.enabled === true; },
      writeArg: function (on) { return on; },
      describe: function (on) { return on ? "on - compact input-field frost" : "off - outer-panel frost"; },
      lockFile: "claude-desktop-extra.jsonc",
      errorPrefix: "Could not change frost placement: ",
      toast: function (on) { return on ? "Input-field frost enabled" : "Outer-panel frost restored"; }
    });
  }

  function renderSidebarSessionsRow(panel) {
    return renderToggleRow(panel, {
      title: "Sessions in the sidebar",
      note: "Add a Sessions row under Search in the Chat and Code tab sidebars (manageable in Edit sidebar and More). " +
        "Opens the full list with Active and Archived tabs. Applies live.",
      keywords: "sessions archived archive list view all history sidebar nav chat recents",
      ariaLabel: "Sessions in the sidebar",
      read: "sidebarSessionsRead", write: "sidebarSessionsSet",
      hideIf: function (res) { return failed(res) && /Linux only/.test(reason(res)); },
      isOn: function (r) { return r.enabled === true; },
      writeArg: function (on) { return on; },
      describe: function (on) { return on ? "on - Sessions row in the sidebar" : "off - upstream sidebar"; },
      lockFile: "claude-desktop-extra.jsonc",
      errorPrefix: "Could not change the Sessions row: ",
      toast: function (on) { return on ? "Sessions row added to the sidebar" : "Sessions row removed"; }
    });
  }

  // System section in the Code side panel, with its temperature unit. Main
  // side: cdb-system-info:* in js/extra_settings_main.js; the page script in
  // js/system_info_page.js reads both on every page load, so they apply live.
  function renderSystemInfoRow(panel) {
    var row = renderToggleRow(panel, {
      title: "System info in the side panel",
      note: "Add a System section with CPU, memory and disk use under Changes in a local Code session's side panel. " +
        "Show more adds use per thread, load, CPU temperature, swap and disk size. Applies live.",
      keywords: "system cpu memory ram disk storage space usage load temperature swap monitor side panel rail",
      ariaLabel: "System info in the side panel",
      read: "systemInfoRead", write: "systemInfoSet",
      hideIf: function (res) { return failed(res) && /Linux only/.test(reason(res)); },
      isOn: function (r) { return r.enabled === true; },
      writeArg: function (on) { return on; },
      describe: function (on) { return on ? "on - System section in the side panel" : "off - upstream side panel"; },
      lockFile: "claude-desktop-extra.jsonc",
      errorPrefix: "Could not change System info: ",
      toast: function (on) { return on ? "System section added to the side panel" : "System section removed"; }
    });
    if (!row || typeof api.systemInfoUnitRead !== "function" || typeof api.systemInfoUnitSet !== "function") return row;

    var node = el("div", "cdbx-row"), main = el("div", "cdbx-row-main"), aside = el("div", "cdbx-row-aside");
    main.appendChild(el("div", "cdbx-id", "Temperature unit"));
    main.appendChild(el("div", "cdbx-note", "Unit of the CPU temperature in the System section's details. Applies live."));
    var state = el("div", "cdbx-state", "Loading...");
    main.appendChild(state);
    var select = el("select", "cdbx-select");
    select.setAttribute("aria-label", "Temperature unit");
    [["F", "Fahrenheit (\u00b0F)"], ["C", "Celsius (\u00b0C)"]].forEach(function (pair) {
      var option = el("option", "", pair[1]); option.value = pair[0]; select.appendChild(option);
    });
    select.disabled = true;
    aside.appendChild(select);
    node.appendChild(main); node.appendChild(aside);
    row.host.appendChild(node);

    function describe(unit) { return unit === "C" ? "Celsius" : "Fahrenheit (default)"; }
    api.systemInfoUnitRead().then(function (res) {
      if (failed(res)) { state.textContent = "Unavailable: " + reason(res); return; }
      select.value = res.unit === "C" ? "C" : "F";
      if (res.lockedByJsonc) { state.textContent = describe(select.value) + " - set in claude-desktop-extra.jsonc"; return; }
      state.textContent = describe(select.value);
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
          state.textContent = describe(next);
          toast(next === "C" ? "Temperature in Celsius" : "Temperature in Fahrenheit");
        }, function (err) { fail(err && err.message ? err.message : String(err)); });
      });
    }, function (err) { state.textContent = "Unavailable: " + (err && err.message ? err.message : String(err)); });
    return row;
  }

  function renderGithubAlertsRow(panel) {
    return renderToggleRow(panel, {
      section: "Chat appearance",
      title: "GitHub alert callouts",
      note: "Render markdown alerts (a blockquote opening with [!NOTE], [!TIP], [!IMPORTANT], [!WARNING] or " +
        "[!CAUTION]) as coloured callouts with a label instead of the literal marker. Applies live to open chats.",
      keywords: "markdown alert note tip warning caution callout blockquote github admonition",
      ariaLabel: "GitHub alert callouts",
      read: "githubAlertsRead", write: "githubAlertsSet",
      hideIf: function (res) { return failed(res) && /Linux only/.test(reason(res)); },
      isOn: function (r) { return r.enabled === true; },
      writeArg: function (on) { return on; },
      describe: function (on) { return on ? "on - alerts render as callouts" : "off - alert markers stay literal text"; },
      lockFile: "claude-desktop-extra.jsonc",
      errorPrefix: "Could not change alert rendering: ",
      toast: function (on) { return on ? "GitHub alert callouts enabled" : "Alert rendering restored"; }
    });
  }

  function renderGithubAlertIconsRow(panel) {
    return renderToggleRow(panel, {
      section: "Chat appearance",
      sharedSection: true,
      title: "Alert icons",
      note: "Show a small icon before the label of every callout. Off by default: the accent bar and the label " +
        "highlight the alert on their own. Requires GitHub alert callouts. Applies live.",
      keywords: "markdown alert callout icon glyph label",
      ariaLabel: "Alert icons",
      read: "githubAlertIconsRead", write: "githubAlertIconsSet",
      hideIf: function (res) { return failed(res) && /Linux only/.test(reason(res)); },
      isOn: function (r) { return r.enabled === true; },
      writeArg: function (on) { return on; },
      describe: function (on) { return on ? "on - icon before each label" : "off - label only"; },
      lockFile: "claude-desktop-extra.jsonc",
      errorPrefix: "Could not change alert icons: ",
      toast: function (on) { return on ? "Alert icons enabled" : "Alert icons off"; }
    });
  }

  function renderThemes(panel, target) {
    clear(panel);
    panel.appendChild(el("div", "cdbx-h1", "Themes"));
    panel.appendChild(el("div", "cdbx-sub",
      "Every theme this build knows about: built-ins, the bundled community palettes and your own. " +
      "Colors apply live in every window; a theme's custom spinner shape needs a restart."));

    renderTransparentChatComposerRow(panel);
    renderFrostedReplyFieldRow(panel);
    if (target && target.rowTitle) flashRowByTitle(panel, target.rowTitle);

    var status = el("div", "cdbx-empty", "Loading themes...");
    panel.appendChild(status);

    api.themesList().then(function (result) {
      if (failed(result)) {
        status.className = "cdbx-error";
        status.textContent = "Themes are unavailable: " + reason(result);
        return;
      }
      status.remove();

      var search = el("input", "cdbx-search");
      search.type = "search";
      search.placeholder = "Filter " + result.entries.length + " themes";
      panel.appendChild(search);
      if (!(target && target.rowTitle)) focusFilter(search);

      var host = el("div", "cdbx-sections");
      panel.appendChild(host);

      // The backdrop and overlay rows sit above the filter.
      var backdropCtrl = renderBackdropRow(panel, search);
      var overlayName = null;
      renderOverlayRow(panel, search, function (name) {
        if (name === overlayName) return;
        overlayName = name;
        if (typeof draw === "function") draw(search.value);
      });

      // The file a click here writes to. Which of the two it is depends on what
      // exists on disk, so it comes from the main process and the link follows
      // it - and an apply reports the file it really wrote, which wins.
      var savePath = result.savePath || result.configPath;
      var saveRow = null;
      function drawSaveRow() {
        var row = savePath ? pathRow("Your choice is saved to", savePath, cfgLocation(savePath)) : null;
        if (saveRow && row) panel.replaceChild(row, saveRow);
        else if (row) panel.appendChild(row);
        saveRow = row;
      }
      drawSaveRow();

      var active = result.active || null;

      function card(entry) {
        var node = el("button", "cdbx-card" + (entry.name === active ? " cdbx-on" : ""));
        node.type = "button";

        var dots = el("div", "cdbx-dots");
        (entry.light || []).forEach(function (color) {
          var dot = el("span", "cdbx-dot");
          dot.style.background = color;
          dots.appendChild(dot);
        });
        if ((entry.light || []).length && (entry.dark || []).length) {
          dots.appendChild(el("span", "cdbx-dots-sep"));
        }
        (entry.dark || []).forEach(function (color) {
          var dot = el("span", "cdbx-dot");
          dot.style.background = color;
          dots.appendChild(dot);
        });
        node.appendChild(dots);
        node.appendChild(el("div", "cdbx-cardname", entry.displayName));
        node.appendChild(el("div", "cdbx-badge",
          entry.source + (entry.name === active ? (overlayName ? " - active + overlay" : " - active") : "")));

        node.addEventListener("click", function () {
          api.themesApply(entry.name).then(function (res) {
            if (failed(res)) {
              toast("Could not apply " + entry.displayName + ": " + reason(res), true);
              return;
            }
            active = entry.name;
            draw(search.value);
            if (backdropCtrl && typeof backdropCtrl.refresh === "function") backdropCtrl.refresh();
            // The engine reports the file it actually wrote; if that is not the
            // one we predicted, the row follows it rather than staying wrong.
            if (res.saved && res.saved !== savePath) {
              savePath = res.saved;
              drawSaveRow();
            }
            toast("Applied " + entry.displayName + " - saved to " + (res.saved || "the config file"));
          }, function (err) {
            toast("Could not apply " + entry.displayName + ": " + (err && err.message ? err.message : String(err)), true);
          });
        });
        return node;
      }

      // One pass per keystroke: bucket the matching entries, then render the
      // sections that have any. The filter searches every section at once and a
      // section whose matches are all filtered out disappears with its heading.
      function draw(filter) {
        clear(host);
        var needle = (filter || "").trim().toLowerCase();
        var buckets = {};
        var shown = 0;
        result.entries.forEach(function (entry) {
          var catMatch =
            entry.category === "linux" && "linux distro distros".indexOf(needle) >= 0;
          if (needle &&
              (entry.displayName || "").toLowerCase().indexOf(needle) < 0 &&
              (entry.name || "").toLowerCase().indexOf(needle) < 0 &&
              (entry.category || "").toLowerCase().indexOf(needle) < 0 &&
              !catMatch &&
              (entry.backdrop || "").toLowerCase().indexOf(needle) < 0 &&
              (entry.blurb || "").toLowerCase().indexOf(needle) < 0) return;
          var key = themeBucket(entry);
          if (!buckets[key]) buckets[key] = [];
          buckets[key].push(entry);
          shown++;
        });

        THEME_SECTIONS.forEach(function (section) {
          var list = buckets[section.key];
          if (!list || !list.length) return;
          list.sort(function (a, b) {
            var an = themeName(a), bn = themeName(b);
            return an < bn ? -1 : an > bn ? 1 : 0;
          });
          var head = el("div", "cdbx-sec-h");
          head.appendChild(el("span", "cdbx-sec-t", section.label));
          head.appendChild(el("span", "cdbx-sec-n", String(list.length)));
          host.appendChild(head);
          var grid = el("div", "cdbx-grid");
          list.forEach(function (entry) { grid.appendChild(card(entry)); });
          host.appendChild(grid);
        });

        if (!shown) host.appendChild(el("div", "cdbx-empty", "No theme matches that filter."));
      }

      search.addEventListener("input", function () { draw(search.value); });
      var initFilter = (target && target.filter) ? String(target.filter) : "";
      if (initFilter) search.value = initFilter;
      draw(initFilter);
      if (target && target.rowTitle) {
        setTimeout(function () { flashRowByTitle(panel, target.rowTitle); }, 0);
      }
    }, function (err) {
      status.className = "cdbx-error";
      status.textContent = "Themes are unavailable: " + (err && err.message ? err.message : String(err));
    });
  }

  // --- community features panel --------------------------------------------
  // Only our own switches live here, and all but the two window modes apply
  // live - which is why this panel has no standing restart notice, only the
  // per-row "Restart now" each restart row shows while the running app and the
  // saved setting disagree. Anthropic's own flags, which always need a restart,
  // are a nav entry of their own and carry a permanent notice.
  //
  // "Applies live" was verified per row, not assumed - each live row's note says
  // so, and this is where each one gets it from:
  //   * diff view modes - the main side flips its own `prefEnabled` inside the
  //     pref-set handler and replays upstream's invalidation (nudgeRefetch), so
  //     the git IPC rewrite stops or starts at once; the page half re-reads
  //     state() on a 5s poll and mounts or tears down the dropdown and the
  //     expand button with it.
  //   * panel tabs - the page half polls state() and switches the side panel
  //     to upstream's tabbed mode; switching it off takes a window reload.
  //   * theme picker - the hotkey re-reads the config file on every press.
  //   * tray icon - the set handler re-runs upstream's crash-contained tray
  //     update (globalThis.__cdbTrayRefresh), which re-asks the patched selector.
  // The two polled ones are the reason their notes promise "within a few
  // seconds" rather than "instantly".
  //
  // The two exceptions are the Window rows, and they are exceptions in the
  // other direction, verified just as concretely: frame, controls overlay and
  // native titlebar are all BrowserWindow constructor options, and Electron 44
  // has no live setter for any of them - setHasShadow(false) works, but
  // setTitleBarOverlay(false) throws and setFrame does not exist. So those two
  // notes and toasts say "after a restart", and each row's "Restart now"
  // appears for exactly as long as that restart is still owed. The same goes for
  // the transparent window, the transcript limits and the non-Anthropic models
  // rows, which are read once at startup.

  // Three headlined groups, in this order. A group's `items` are row renderers
  // or one nested group (the Pull requests subgroup under Code). The headline
  // replaces what used to be a per-row section label; nothing here changes what
  // a row does.
  var FEATURE_GROUPS = [
    { title: "Code", sub: "Code tab: panels, files, diffs and sessions", items: [
      renderSidebarSessionsRow,
      renderSystemInfoRow,
      renderPanelTabsRow,
      renderFilesQuickOpenRow,
      renderDiffViewsRow,
      renderTranscriptLimitsRow,
      renderCodeInstructionsRow,
      renderSessionStartAlwaysAllowRow,
      renderJiraTrackerRow,
      { title: "Pull requests", sub: "Auto-fix and auto-archive for your GitHub PRs", items: [
        renderAutoFixAuthorRow,
        renderAutoFixMergeReadyRow,
        renderAutoArchiveGraceRow
      ] }
    ] },
    { title: "App and window", sub: "Look and behavior of the app window, tray and theme", items: [
      renderWindowControlsRow,
      renderNativeTitlebarRow,
      renderWindowTransparencyRow,
      renderTrayIconRow,
      renderThemePickerRow,
      renderCustomShortcutsRow,
      renderTransparentChatComposerRow,
      renderFrostedReplyFieldRow,
      renderGithubAlertsRow,
      renderGithubAlertIconsRow,
      renderDevToolsRow
    ] },
    { title: "Models and 3P", sub: "Extra models and gateway options", items: [
      renderCustomModelsRow,
      renderAllowNonAnthropicModelsRow
    ] },
    { title: "Computer Use", sub: "Computer Use on Linux", items: [
      renderCuEscapeAbortRow
    ] }
  ];

  function renderFeatures(panel, target) {
    clear(panel);
    panel.appendChild(el("div", "cdbx-h1", "Community Features"));
    panel.appendChild(el("div", "cdbx-sub",
      "Optional features this package adds on top of the official build - each applies live unless its " +
      "row says it needs a restart."));

    var search = el("input", "cdbx-search");
    search.type = "search";
    panel.appendChild(search);

    var rows = [];
    // Renders one group into `parent`; answers the node and its rows so the
    // filter can hide a headline whose rows are all hidden.
    function buildGroup(parent, group, nested) {
      var node = el("div", nested ? "cdbx-group cdbx-group-sub" : "cdbx-group");
      node.appendChild(el("div", nested ? "cdbx-sec-h cdbx-sec-h2 cdbx-grouphdr cdbx-grouphdr-sub" : "cdbx-sec-h cdbx-grouphdr", group.title));
      node.appendChild(el("div", "cdbx-sub", group.sub));
      parent.appendChild(node);
      var g = { node: node, rows: [], kids: [] };
      group.items.forEach(function (item) {
        if (typeof item !== "function") {
          var kid = buildGroup(node, item, true);
          g.kids.push(kid);
          return;
        }
        // renderToggleRow answers nothing when the bridge half of a row is missing
        // (older preload, newer page) - such a row is simply not there to filter.
        var row = item(node);
        if (!row) return;
        // The group headline stands in for the per-row label.
        row.head.remove();
        // A row whose read says it does not exist on this platform (hideIf,
        // e.g. a Linux-only switch on the downstream Windows build) is gone:
        // draw again so its headline hides when nothing else is left in it.
        row.spec.onGone = function () { draw(search.value); };
        g.rows.push(row);
        rows.push(row);
      });
      return g;
    }
    var groups = FEATURE_GROUPS.map(function (group) { return buildGroup(panel, group, false); });
    // The two Window rows are three mutually exclusive modes and the only rows
    // that outlive a flip, so they are the one pair here that cannot report
    // itself row by row.
    linkWindowRows(rows);
    search.placeholder = "Filter " + rows.length + " features by name or description";
    // Nothing to filter is not a filter bar: an install whose preload predates
    // every one of these switches gets the explanation below instead.
    if (!rows.length) search.style.display = "none";
    else if (!(target && target.rowTitle)) focusFilter(search);

    var empty = el("div", "cdbx-empty", rows.length
      ? "No feature matches that filter."
      : "No community features are available in this build - reinstall to pick them up.");
    empty.style.display = "none";
    panel.appendChild(empty);

    // Hide, never re-render: each row fills itself in from an async read over
    // IPC, so redrawing on every keystroke would re-fire all of them and reset
    // switches the user just flipped.
    function draw(filter) {
      var needle = (filter || "").trim().toLowerCase();
      var shown = 0;
      rows.forEach(function (row) {
        var hay = (row.spec.title + " " + row.spec.note + " " + (row.spec.keywords || "")).toLowerCase();
        var hit = !row.spec.gone && (!needle || hay.indexOf(needle) >= 0);
        row.head.style.display = hit ? "" : "none";
        row.host.style.display = hit ? "" : "none";
        if (hit) shown++;
      });
      // A headline hides when none of its rows (own or in a subgroup) match.
      function sync(g) {
        var any = g.rows.some(function (row) { return row.host.style.display !== "none"; });
        g.kids.forEach(function (kid) { if (sync(kid)) any = true; });
        g.node.style.display = any ? "" : "none";
        return any;
      }
      groups.forEach(sync);
      empty.style.display = shown ? "none" : "";
    }

    search.addEventListener("input", function () { draw(search.value); });
    var initFilter = (target && target.filter) ? String(target.filter) : "";
    if (initFilter) search.value = initFilter;
    draw(initFilter);
    if (target && target.rowTitle) flashRowByTitle(panel, target.rowTitle);

    jsoncFootnote(panel);
  }

  // The config file a switch page answers to, presented exactly as the other
  // panels present theirs: ONLY the .jsonc is linked, because that is the file
  // a human edits and the one whose value wins per key - a switch it sets
  // renders locked and says so. The .json these switches are persisted to is
  // internal bookkeeping and is deliberately not advertised, the same call the
  // flag list makes. Appended last, after the rows, so it reads as a footnote;
  // a failure is silent because a missing footnote is not worth an error box.
  function jsoncFootnote(panel) {
    if (!api || typeof api.paths !== "function") return;
    api.paths().then(function (res) {
      if (failed(res)) return;
      var paths = (res && res.paths) || {};
      if (!paths.jsonc) return;
      panel.appendChild(pathRow("Switches you set by hand here win over this page",
        paths.jsonc, cfgLocation(paths.jsonc)));
    }, function () {});
  }

  // --- models: Anthropic-compatible endpoints in the Code picker -------------
  // The editor behind the "Custom models" switch of Community Features: the
  // providers (endpoint + key) and the models each one serves. Everything the
  // panel writes goes to claude-desktop-extra.json, except the key, which the
  // main side keeps in a 0600 secrets file and never sends back here - the
  // field is write-only, like the Deployment panel's credentials. A provider
  // that lives in the hand-edited .jsonc is shown locked.
  var EFFORT_LEVELS = ["low", "medium", "high", "xhigh", "max"];

  function renderModels(panel) {
    clear(panel);
    panel.appendChild(el("div", "cdbx-h1", "Custom models"));
    panel.appendChild(el("div", "cdbx-sub",
      "Models from Anthropic-compatible endpoints (DeepSeek, OpenRouter, a gateway) in the Code tab's model " +
      "picker, next to Anthropic's. A session on one of them talks to that provider with your key; everything " +
      "else stays on your subscription. Sub-agents and workflows can use them too."));

    if (!api || typeof api.customModelsConfig !== "function") {
      panel.appendChild(el("div", "cdbx-error",
        "This build's preload does not expose the custom models bridge - reinstall to pick it up."));
      return;
    }

    var status = el("div", "cdbx-empty", "Reading the configuration...");
    panel.appendChild(status);
    api.customModelsConfig().then(function (state) {
      if (failed(state)) {
        status.className = "cdbx-error";
        status.textContent = "The configuration is unavailable: " + reason(state);
        return;
      }
      status.remove();
      drawModels(panel, state);
    }, function (err) {
      status.className = "cdbx-error";
      status.textContent = "The configuration is unavailable: " + (err && err.message ? err.message : String(err));
    });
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
      return { bad: false, text: text + " No model is loaded right now: send a first message, then use \"check again\" to see the context it runs with." };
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
    "Custom models run in local Code sessions on this computer only - not in Chat, SSH, WSL or Cowork sessions. To run Chat and Cowork on your own models, use third-party inference (Extra -> Deployment); it replaces the claude.ai login for this profile.",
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
  function drawModels(panel, state) {
    var host = el("div", "cdbx-models");
    panel.appendChild(host);

    // The last state drawn, for messages that depend on the switch.
    var lastState = state;
    function offHint() {
      return lastState && lastState.configured && !lastState.enabled ? " - turn custom models on above to list it" : "";
    }
    // Every write comes back with the fresh state, so the panel simply
    // redraws from what the main side reports rather than patching the DOM.
    function refresh(res) {
      if (failed(res)) { toast("Could not save: " + reason(res), true); return false; }
      lastState = res;
      clear(host);
      draw(res);
      return true;
    }
    function call(name) {
      var args = Array.prototype.slice.call(arguments, 1);
      return api[name].apply(api, args).then(refresh, function (err) {
        toast("Could not save: " + (err && err.message ? err.message : String(err)), true);
        return false;
      });
    }

    // The window a provider's preset states, if it states one (the hint under
    // the model form's Context window says where the default comes from).
    function presetContext(p, st) {
      var pr = p.preset && (st.presets || []).filter(function (x) { return x.id === p.preset; })[0];
      return pr && pr.context ? pr.context : "";
    }
    function draw(st) {
      // --- the switch: the Community Features row, drawn here too -------------
      // Same row, same switch; off but configured, a warning says nothing on
      // the page is in use, so a configured page is never mistaken for a live one.
      var stList = el("div", "cdbx-list");
      var stRow = el("div", "cdbx-row cdbx-models-status");
      var stMain = el("div", "cdbx-row-main");
      stMain.appendChild(el("div", "cdbx-id", "Custom models"));
      var stateLine = el("div", "cdbx-state");
      var n = st.models;
      var usable = (st.providers || []).filter(function (p) { return p.models.length; }).length;
      if (!st.configured) {
        stateLine.textContent = "No model configured yet - add a provider and a model below.";
      } else if (st.enabled) {
        // Agrees with the routing state: models are only in the picker while
        // the local forwarder routes them.
        var what = n + " model" + (n === 1 ? "" : "s") + " from " + usable + " provider" + (usable === 1 ? "" : "s");
        var rs = st.routing;
        stateLine.textContent = (!rs || rs.ok ? "On - " + what + " in the Code picker"
          : rs.starting ? "On - " + what + "; they are listed once the local forwarder has started"
          : "On, but not listed right now - " + what + " configured; the note below says why") +
          (st.lockedByJsonc ? " (switch set in claude-desktop-extra.jsonc)" : "");
      } else {
        stateLine.textContent = "Off - " + n + " model" + (n === 1 ? "" : "s") + " configured but not listed" +
          (st.lockedByJsonc ? " (switch set in claude-desktop-extra.jsonc)" : "");
      }
      stMain.appendChild(stateLine);
      if (st.configured && !st.enabled) {
        stMain.appendChild(el("div", "cdbx-note cdbx-models-off",
          "Nothing on this page is in use while the switch is off: the picker does not list these models and " +
          "no session is routed. The settings below are kept for when it is on."));
      }
      // Routing: say that the Code tab's requests pass through the app (and
      // what that costs), that it is starting, or why the models are not
      // listed (another gateway, no socket...).
      if (st.enabled && st.routing) {
        stMain.appendChild(st.routing.ok
          ? el("div", "cdbx-note cdbx-models-routing",
            "While Custom models is on, the Code tab's requests pass through a local forwarder inside this app: " +
            "requests for these models go to their providers, every other request goes on to Anthropic unchanged.")
          : st.routing.starting
            ? el("div", "cdbx-note cdbx-models-routing", "The local forwarder for these models is starting.")
            : el("div", "cdbx-note cdbx-models-warn cdbx-models-routing",
              "These models are not listed right now: " + (st.routing.reason || "the local forwarder is not running") + "."));
      }
      stRow.appendChild(stMain);
      var stAside = el("div", "cdbx-row-aside");
      var flip = el("button", "cdbx-switch cdbx-models-switch");
      flip.type = "button";
      flip.setAttribute("role", "switch");
      flip.setAttribute("aria-checked", st.enabled ? "true" : "false");
      flip.setAttribute("aria-label", "custom models in the Code model picker");
      flip.disabled = !st.configured || !!st.lockedByJsonc;
      if (!st.configured) flip.title = "Add a provider and a model first";
      else if (st.lockedByJsonc) flip.title = "Set in claude-desktop-extra.jsonc - edit that file to change it";
      flip.addEventListener("click", function () {
        if (flip.disabled) return;
        flip.disabled = true;
        api.customModelsSet(!st.enabled).then(function (r) {
          if (failed(r)) { flip.disabled = false; toast("Could not change custom models: " + reason(r), true); return; }
          toast(st.enabled ? "Custom models off - open sessions stop routing now; the picker is stock again on the next reload"
            : "Custom models on - reload the Code tab to see them in the picker");
          call("customModelsConfig");
        });
      });
      stAside.appendChild(flip);
      stRow.appendChild(stAside);
      stList.appendChild(stRow);
      host.appendChild(stList);
      // What custom models cannot do, always in view - switch on or off.
      var limits = el("div", "cdbx-note cdbx-models-limits");
      limits.setAttribute("role", "note");
      var limitList = el("ul", "cdbx-cubg-restr");
      MODEL_LIMITS.forEach(function (t) {
        var li = el("li", null);
        setLinkedText(li, t, [{ text: "Deployment", kind: "deploy" }]);
        limitList.appendChild(li);
      });
      limits.appendChild(limitList);
      host.appendChild(limits);
      if (st.configured && !st.lockedByJsonc) {
        // The picker is drawn from the page's bootstrap: a new model shows up
        // there after a reload of the Code tab (the routing itself is live).
        var reload = el("button", "cdbx-btn cdbx-models-reload", "Reload the Code tab");
        reload.type = "button";
        reload.title = "Reloads this page so the model picker lists the current models. Open sessions keep running.";
        reload.addEventListener("click", function () {
          // Close the settings dialog first (Escape, as the user would), or the
          // reloaded page opens it again on its first section.
          try { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", keyCode: 27, bubbles: true, cancelable: true })); } catch (e) {}
          // Cancelable: the DOM tests listen and stop the real reload.
          if (!document.dispatchEvent(new CustomEvent("cdbx:reload", { cancelable: true }))) return;
          setTimeout(function () {
            try { window.location.reload(); } catch (e) { toast("Could not reload: " + (e && e.message ? e.message : String(e)), true); }
          }, 120);
        });
        host.appendChild(reload);
      }

      // --- providers ----------------------------------------------------------
      var h = el("div", "cdbx-sec-h");
      h.appendChild(el("span", "cdbx-sec-t", "Providers"));
      h.appendChild(el("span", "cdbx-sec-n", String((st.providers || []).length)));
      host.appendChild(h);
      if (!(st.providers || []).length) {
        host.appendChild(el("div", "cdbx-empty", "None yet."));
      }
      (st.providers || []).forEach(function (p) { host.appendChild(providerCard(p, st)); });

      // --- add a provider: a button, the form opens under it like Add a model
      var addProv = el("button", "cdbx-btn cdbx-models-add-provider", "Add a provider");
      addProv.type = "button";
      addProv.addEventListener("click", function () {
        if (host.querySelector(".cdbx-models-form-provider-new")) return;
        var f = providerForm(null, st);
        f.classList.add("cdbx-models-form-provider-new");
        host.insertBefore(f, addProv.nextSibling);
      });
      host.appendChild(addProv);

      // --- web search: one app-wide choice ------------------------------------
      // The CLI answers every web search with a separate one-tool request to a
      // small Anthropic model, whatever the session's model. This picks the
      // custom model that request goes to instead - or leaves it to Anthropic.
      var hw = el("div", "cdbx-sec-h");
      hw.appendChild(el("span", "cdbx-sec-t", "Web search"));
      host.appendChild(hw);
      var wsRow = el("div", "cdbx-row");
      var wsMain = el("div", "cdbx-row-main");
      wsMain.appendChild(el("div", "cdbx-id", "Web search model"));
      wsMain.appendChild(el("div", "cdbx-note",
        "Every web search in a Code session is a separate request the CLI sends to a small Anthropic model. " +
        "Send it to one of your custom models instead, or to another Claude model. Only models with the web " +
        "search tool are offered. Applies at once, open sessions included."));
      if (st.searchConflict) wsMain.appendChild(el("div", "cdbx-note cdbx-models-warn", st.searchConflict));
      wsRow.appendChild(wsMain);
      var wsAside = el("div", "cdbx-row-aside");
      var wsSel = el("select", "cdbx-select cdbx-models-websearch");
      var wsNone = el("option", "", "Anthropic's default");
      wsNone.value = "";
      wsSel.appendChild(wsNone);
      (st.providers || []).forEach(function (p) {
        p.models.forEach(function (m) {
          if (m.webSearch === false) return;
          var o = el("option", "", p.id + " / " + m.name);
          o.value = m.alias;
          wsSel.appendChild(o);
        });
      });
      (st.anthropicModels || []).forEach(function (m) {
        var o = el("option", "", "Anthropic / " + m.name);
        o.value = m.id;
        wsSel.appendChild(o);
      });
      wsSel.value = st.webSearch || "";
      if (wsSel.value !== (st.webSearch || "")) wsSel.value = "";
      wsSel.disabled = !!st.webSearchLocked;
      if (st.webSearchLocked) wsSel.title = "Set in claude-desktop-extra.jsonc - edit that file to change it";
      wsSel.addEventListener("change", function () {
        wsSel.disabled = true;
        call("customModelsWebSearchSet", wsSel.value).then(function (okd) {
          if (okd) toast(wsSel.value ? "Web searches now go to " + wsSel.options[wsSel.selectedIndex].textContent
            : "Web searches back on Anthropic's default");
          else wsSel.disabled = false;
        });
      });
      wsAside.appendChild(wsSel);
      wsRow.appendChild(wsAside);
      host.appendChild(wsRow);

      // --- small/fast model: the CLI's ANTHROPIC_SMALL_FAST_MODEL slot --------
      // Covers WebFetch page synthesis, the mid-turn intent classifier, and -
      // when the web-search model above is unset - the web-search sub-request.
      var hf = el("div", "cdbx-sec-h");
      hf.appendChild(el("span", "cdbx-sec-t", "Small / fast model"));
      host.appendChild(hf);
      var sfRow = el("div", "cdbx-row");
      var sfMain = el("div", "cdbx-row-main");
      sfMain.appendChild(el("div", "cdbx-id", "Small / fast model"));
      sfMain.appendChild(el("div", "cdbx-note",
        "The model the CLI uses for light background work: WebFetch's page summary, the classifier that runs " +
        "during a turn, and web searches when no web search model is set above. Point it at a custom model to " +
        "keep that work off your subscription, or at another Claude model. Takes effect when a session opens."));
      sfRow.appendChild(sfMain);
      var sfAside = el("div", "cdbx-row-aside");
      var sfSel = el("select", "cdbx-select cdbx-models-smallfast");
      var sfNone = el("option", "", "Anthropic's default");
      sfNone.value = "";
      sfSel.appendChild(sfNone);
      (st.providers || []).forEach(function (p) {
        p.models.forEach(function (m) {
          var o = el("option", "", p.id + " / " + m.name);
          o.value = m.alias;
          sfSel.appendChild(o);
        });
      });
      (st.anthropicModels || []).forEach(function (m) {
        var o = el("option", "", "Anthropic / " + m.name);
        o.value = m.id;
        sfSel.appendChild(o);
      });
      var sfCur = (st.smallFastModel || "").replace(/\[1m\]$/, "");
      sfSel.value = sfCur;
      if (sfSel.value !== sfCur) sfSel.value = "";
      sfSel.disabled = !!st.smallFastModelLocked;
      if (st.smallFastModelLocked) sfSel.title = "Set in claude-desktop-extra.jsonc - edit that file to change it";
      sfSel.addEventListener("change", function () {
        sfSel.disabled = true;
        call("customModelsSmallFastSet", sfSel.value).then(function (okd) {
          if (okd) toast(sfSel.value ? "Small/fast work now goes to " + sfSel.options[sfSel.selectedIndex].textContent
            : "Small/fast work back on Anthropic's default");
          else sfSel.disabled = false;
        });
      });
      sfAside.appendChild(sfSel);
      sfRow.appendChild(sfAside);
      host.appendChild(sfRow);

      // --- sub-agents ---------------------------------------------------------
      // Each model is also a sub-agent type Claude launches by name (its row
      // says which; the model form edits it). Two app-wide choices here: the
      // model of the sub-agents that name none, and the system-prompt line.
      // Both are handed to the CLI when a session opens, unlike the routing.
      var hs = el("div", "cdbx-sec-h");
      hs.appendChild(el("span", "cdbx-sec-t", "Sub-agents"));
      host.appendChild(hs);
      var saRow = el("div", "cdbx-row");
      var saMain = el("div", "cdbx-row-main");
      saMain.appendChild(el("div", "cdbx-id", "Default sub-agent model"));
      saMain.appendChild(el("div", "cdbx-note",
        "Every model above is also a sub-agent type Claude can launch by name. This sets the model of " +
        "sub-agents that name none: Claude Code's general-purpose and Plan types, and a workflow's agent() " +
        "without a model. Explore is pinned to the session's model. Read when a session opens."));
      saRow.appendChild(saMain);
      var saAside = el("div", "cdbx-row-aside");
      var saSel = el("select", "cdbx-select cdbx-models-subagent");
      var saNone = el("option", "", "Claude Code's default");
      saNone.value = "";
      saSel.appendChild(saNone);
      (st.providers || []).forEach(function (p) {
        p.models.forEach(function (m) {
          var o = el("option", "", p.id + " / " + m.name);
          o.value = m.alias;
          saSel.appendChild(o);
        });
      });
      var saCur = (st.subagentModel || "").replace(/\[1m\]$/, "");
      saSel.value = saCur;
      if (saSel.value !== saCur) saSel.value = "";
      saSel.disabled = !!st.subagentModelLocked;
      if (st.subagentModelLocked) saSel.title = "Set in claude-desktop-extra.jsonc - edit that file to change it";
      saSel.addEventListener("change", function () {
        saSel.disabled = true;
        call("customModelsSubagentSet", saSel.value).then(function (okd) {
          if (okd) toast(saSel.value ? "New sessions run unnamed sub-agents on " + saSel.options[saSel.selectedIndex].textContent
            : "Unnamed sub-agents back on Claude Code's default");
          else saSel.disabled = false;
        });
      });
      saAside.appendChild(saSel);
      saRow.appendChild(saAside);
      host.appendChild(saRow);

      var anRow = el("div", "cdbx-row");
      var anMain = el("div", "cdbx-row-main");
      anMain.appendChild(el("div", "cdbx-id", "Tell Claude about custom models"));
      anMain.appendChild(el("div", "cdbx-note",
        "Adds one line to the system prompt of every new session: the ids, the sub-agent types and how to use " +
        "them in the Agent tool and in workflows. Without it Claude only knows what your CLAUDE.md says."));
      if (st.announce && st.announceText) {
        var anText = el("div", "cdbx-note cdbx-models-announce", st.announceText);
        anMain.appendChild(anText);
      }
      anRow.appendChild(anMain);
      var anAside = el("div", "cdbx-row-aside");
      var anBox = el("button", "cdbx-switch cdbx-models-announce-box");
      anBox.type = "button";
      anBox.setAttribute("role", "switch");
      anBox.setAttribute("aria-checked", st.announce !== false ? "true" : "false");
      anBox.setAttribute("aria-label", "tell Claude about custom models in the system prompt");
      anBox.disabled = !!st.announceLocked;
      if (st.announceLocked) anBox.title = "Set in claude-desktop-extra.jsonc - edit that file to change it";
      anBox.addEventListener("click", function () {
        if (anBox.disabled) return;
        anBox.disabled = true;
        var want = anBox.getAttribute("aria-checked") !== "true";
        call("customModelsAnnounceSet", want).then(function (okd) {
          if (okd) toast(want ? "New sessions are told about the custom models" : "New sessions are not told - CLAUDE.md is on its own");
          else anBox.disabled = false;
        });
      });
      anAside.appendChild(anBox);
      anRow.appendChild(anAside);
      host.appendChild(anRow);

      // A Code session has custom models or Remote Control, never both. Off
      // (default): upstream behavior. On: the app's own "Remote Control on by
      // default" wins for new sessions on a Claude model.
      var rcRow = el("div", "cdbx-row");
      var rcMain = el("div", "cdbx-row-main");
      rcMain.appendChild(el("div", "cdbx-id", "Prefer Remote Control in new sessions"));
      rcMain.appendChild(el("div", "cdbx-note",
        "A Code session has either custom models or Remote Control. With this on and the app's own " +
        "\"Remote Control on by default\" setting, new sessions on a Claude model start without custom models, " +
        "so that Remote Control can connect. Sessions you start on a custom model keep custom models."));
      rcRow.appendChild(rcMain);
      var rcAside = el("div", "cdbx-row-aside");
      var rcBox = el("button", "cdbx-switch cdbx-models-prefer-rc-box");
      rcBox.type = "button";
      rcBox.setAttribute("role", "switch");
      rcBox.setAttribute("aria-checked", st.preferRemoteControl === true ? "true" : "false");
      rcBox.setAttribute("aria-label", "prefer Remote Control in new sessions");
      rcBox.disabled = !!st.preferRemoteControlLocked;
      if (st.preferRemoteControlLocked) rcBox.title = "Set in claude-desktop-extra.jsonc - edit that file to change it";
      rcBox.addEventListener("click", function () {
        if (rcBox.disabled) return;
        rcBox.disabled = true;
        var want = rcBox.getAttribute("aria-checked") !== "true";
        call("customModelsPreferRemoteControlSet", want).then(function (okd) {
          if (okd) toast(want ? "New sessions on a Claude model start without custom models, for Remote Control" : "New sessions start with custom models");
          else rcBox.disabled = false;
        });
      });
      rcAside.appendChild(rcBox);
      rcRow.appendChild(rcAside);
      host.appendChild(rcRow);

      var files = el("div", "cdbx-note cdbx-models-files",
        "Keys are stored in " + (st.paths && st.paths.secrets) + " (0600), never in the files below. " +
        "Routing changes (a key, a model, a provider) reach open sessions at once. " +
        "New models show in the picker after the Code tab reloads. Sub-agent types, the default sub-agent " +
        "model, the small/fast model and the system-prompt line are handed to each session as it opens. A " +
        "session opened while custom models were off needs reopening.");
      host.appendChild(files);
      // Every panel ends in the files behind it, as links (see pathRow).
      if (st.paths && st.paths.json) {
        host.appendChild(pathRow("Providers and models (written by this page)", st.paths.json, cfgLocation(st.paths.json)));
      }
      if (st.paths && st.paths.jsonc) {
        host.appendChild(pathRow("Providers set by hand here are shown locked", st.paths.jsonc, cfgLocation(st.paths.jsonc)));
      }
    }

    function providerCard(p, st) {
      var card = el("div", "cdbx-models-card" + (p.locked ? " cdbx-models-locked" : ""));
      var head = el("div", "cdbx-row");
      var main = el("div", "cdbx-row-main");
      main.appendChild(el("div", "cdbx-id", p.id + (p.locked ? " - set in claude-desktop-extra.jsonc" : "")));
      main.appendChild(el("div", "cdbx-note", p.baseUrl +
        (p.native ? " - Anthropic's API on your API credit: the CLI's requests go as they are (prompt caching kept), " +
          "Claude models listed as claude-" + p.id + "-<model> next to the subscription's" : "") +
        (p.locked ? " - locked: this provider and its models are edited in that file, not here" : "")));
      var keyLine = p.keyNotNeeded === true || (p.noKey && p.keySource === "none") ? "API key: not needed"
        : p.keyOk
        ? "API key: " + ({ value: "in the config file", env: "from the environment", file: "from a key file", stored: "stored" })[p.keySource]
        : "API key: MISSING - sessions on these models fail until one is set";
      main.appendChild(el("div", "cdbx-state" + (p.keyOk ? "" : " cdbx-models-warn"), keyLine +
        " - effort levels " + (p.effort || []).join("/") +
        (p.sessionHeader ? " - session header " + p.sessionHeader : "")));
      // Keyless, but not on this machine: say what that means.
      if (p.noKeyRemote) main.appendChild(el("div", "cdbx-note cdbx-models-warn cdbx-models-nokey-remote", NO_KEY_REMOTE));
      // Models skipped because even under this provider's prefix they would
      // be listed with one of Anthropic's own ids (a provider named "opus"):
      // they are not in the list below, so they are named here, with a way
      // to drop them from the file.
      if (p.shadowed && p.shadowed.length) {
        var one = p.shadowed.length === 1;
        var sh = el("div", "cdbx-note cdbx-models-warn cdbx-models-shadowed", "Skipped: " + p.shadowed.join(", ") +
          " - listed under this provider's id, " + (one ? "it" : "they") + " would still carry one of Anthropic's own " +
          "model ids and take those sessions away from your subscription. Give the provider another id" +
          (p.locked ? " in claude-desktop-extra.jsonc." : ", or remove " + (one ? "it" : "them") + "."));
        if (!p.locked) {
          var shRm = el("button", "cdbx-clear", one ? "remove it" : "remove them");
          shRm.type = "button";
          shRm.addEventListener("click", function () {
            var chain = Promise.resolve(true);
            p.shadowed.forEach(function (id) {
              chain = chain.then(function (okd) { return okd ? call("customModelsModelDelete", p.id, id) : false; });
            });
            chain.then(function (okd) { if (okd) toast("Removed " + p.shadowed.join(", ") + " from " + p.id); });
          });
          sh.appendChild(shRm);
        }
        main.appendChild(sh);
      }
      // The result of the last test, on the card itself: a toast alone is
      // gone in seconds and sits far from the button.
      var testLine = el("div", "cdbx-note cdbx-models-testline");
      testLine.hidden = true;
      main.appendChild(testLine);
      head.appendChild(main);
      var aside = el("div", "cdbx-row-aside");
      var test = el("button", "cdbx-clear", "test");
      test.type = "button";
      test.title = "Send a minimal request to the first model" + (p.keyNotNeeded === true || (p.noKey && p.keySource === "none") ? " (no key needed)" : " with the stored key");
      function showTest(text, bad) {
        testLine.textContent = text;
        testLine.className = "cdbx-note cdbx-models-testline" + (bad ? " cdbx-models-warn" : "");
        testLine.hidden = false;
        toast(text, bad);
      }
      test.addEventListener("click", function () {
        // Never a silent button: what is missing is said instead.
        if (!p.keyOk) { showTest("Provider " + p.id + ": no API key - edit the provider and paste one", true); return; }
        if (!p.models.length) { showTest("Provider " + p.id + ": add a model first (test sends a minimal request to the first model)", true); return; }
        test.disabled = true;
        test.textContent = "testing...";
        api.customModelsTest(p.id).then(function (r) {
          test.disabled = false;
          test.textContent = "test";
          if (failed(r)) showTest("Provider " + p.id + ": " + reason(r), true);
          else { var tt = modelsTestText(p.id, r); showTest(tt.text, tt.bad); }
        }, function (err) {
          test.disabled = false;
          test.textContent = "test";
          showTest("Provider " + p.id + ": " + (err && err.message ? err.message : String(err)), true);
        });
      });
      aside.appendChild(test);
      if (!p.locked) {
        var edit = el("button", "cdbx-clear", "edit");
        edit.type = "button";
        edit.addEventListener("click", function () {
          if (card.querySelector(".cdbx-models-form")) return;
          card.appendChild(providerForm(p, st));
        });
        aside.appendChild(edit);
        var del = el("button", "cdbx-clear", "remove");
        del.type = "button";
        del.title = "Removes the provider, its models and its stored key";
        // Two clicks within 15 s: long enough to read the label, short
        // enough that a stray click a minute later removes nothing.
        del.addEventListener("click", function () {
          if (!del.classList.contains("cdbx-armed")) {
            del.classList.add("cdbx-armed");
            del.textContent = "remove? click again";
            setTimeout(function () { del.classList.remove("cdbx-armed"); del.textContent = "remove"; }, 15000);
            return;
          }
          call("customModelsProviderDelete", p.id).then(function (okd) {
            if (okd) toast("Provider " + p.id + " removed");
          });
        });
        aside.appendChild(del);
      }
      head.appendChild(aside);
      card.appendChild(head);

      // models of this provider
      var list = el("div", "cdbx-list cdbx-models-list");
      if (!p.models.length) list.appendChild(el("div", "cdbx-empty", "No model yet - the provider is idle until one is added."));
      p.models.forEach(function (m) {
        var row = el("div", "cdbx-row");
        var rm = el("div", "cdbx-row-main");
        rm.appendChild(el("div", "cdbx-id", m.name + (m.name !== m.id && m.name.indexOf(m.id + " (") !== 0 ? "  (" + m.id + ")" : "")));
        var traits = [];
        traits.push("in the picker as " + (Array.isArray(m.listedAs) && m.listedAs.length ? m.listedAs.join(" and ") : m.alias));
        traits.push(m.context === "1m" ? "1M context" : m.context === "both" ? "200k and a 1M twin" : (m.context || "200k") + " context");
        traits.push(m.thinking ? "default effort " + m.effortDefault : "no thinking");
        traits.push(m.vision ? "images" : "no images");
        traits.push(m.webSearch === false ? "no web search tool" : "web search tool");
        traits.push(m.agent === false ? "no sub-agent type" : "sub-agent type " + (m.agentName || "?"));
        if (m.badge) traits.push("badge \"" + m.badge + "\"");
        rm.appendChild(el("div", "cdbx-note", traits.join(" - ")));
        row.appendChild(rm);
        if (!p.locked) {
          var ra = el("div", "cdbx-row-aside");
          var me = el("button", "cdbx-clear", "edit");
          me.type = "button";
          me.addEventListener("click", function () {
            if (row.querySelector(".cdbx-models-form")) return;
            row.appendChild(modelForm(p, m));
          });
          ra.appendChild(me);
          var md = el("button", "cdbx-clear", "remove");
          md.type = "button";
          md.addEventListener("click", function () {
            call("customModelsModelDelete", p.id, m.id).then(function (okd) {
              if (okd) toast("Model " + m.id + " removed from " + p.id);
            });
          });
          ra.appendChild(md);
          row.appendChild(ra);
        }
        list.appendChild(row);
      });
      card.appendChild(list);
      if (!p.locked) {
        var actions = el("div", "cdbx-models-actions cdbx-models-card-actions");
        // The provider's own list: tick what to add. Effort levels follow the
        // preset's knowledge when there is any; detect covers the rest.
        var fetchBtn = el("button", "cdbx-btn", "Fetch models");
        fetchBtn.type = "button";
        fetchBtn.title = "Ask the provider which models it serves";
        fetchBtn.addEventListener("click", function () {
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
            toast("Could not list models: " + (err && err.message ? err.message : String(err)), true);
          });
        });
        actions.appendChild(fetchBtn);
        var add = el("button", "cdbx-btn cdbx-models-add", "Add a model");
        add.type = "button";
        add.addEventListener("click", function () {
          if (card.querySelector(".cdbx-models-form-model-new")) return;
          var f = modelForm(p, null);
          f.classList.add("cdbx-models-form-model-new");
          card.insertBefore(f, actions);
        });
        actions.appendChild(add);
        card.appendChild(actions);
      }
      return card;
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
        filter = input("text", "", "filter (e.g. qwen, glm)");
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
            if (m.vision === false) payload.vision = false; // the gateway's model info says no images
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
      var close = el("button", "cdbx-clear", "close");
      close.type = "button";
      close.addEventListener("click", function () { box.remove(); });
      act.appendChild(close);
      box.appendChild(act);
      return box;
    }

    function field(form, label, control, note) {
      var row = el("div", "cdbx-row cdbx-models-field");
      var main = el("div", "cdbx-row-main");
      main.appendChild(el("div", "cdbx-id", label));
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
        "Stored in a 0600 file in this profile, never shown again, sent only to that endpoint.");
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
      var detect = el("button", "cdbx-clear", "detect");
      detect.type = "button";
      detect.title = "Send one minimal request with each level to this provider's first model and tick the ones it accepts";
      detect.disabled = !(existing && existing.keyOk && existing.models.length);
      if (detect.disabled) detect.title = existing ? (existing.keyOk ? "Needs at least one model" : "Needs the key and at least one model") : "Save the provider and add a model first";
      detect.addEventListener("click", function () {
        detect.disabled = true;
        detect.textContent = "detecting...";
        api.customModelsEffortProbe(existing.id, "").then(function (r) {
          detect.disabled = false;
          detect.textContent = "detect";
          if (failed(r)) { toast("Could not detect: " + reason(r), true); return; }
          EFFORT_LEVELS.forEach(function (lv) { levelBoxes[lv].checked = r.accepted.indexOf(lv) !== -1; });
          var refused = Object.keys(r.rejected || {});
          toast(existing.id + " accepts " + r.accepted.join(", ") + (refused.length ? " - refused: " + refused.join(", ") : "") + " - Save to apply");
        }, function (err) {
          detect.disabled = false;
          detect.textContent = "detect";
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
          if (r.keyCleared || r.headersCleared) {
            toast("Provider " + (existing ? existing.id : payload.id.trim()) + " saved - its base URL moved to another host, so " +
              (r.keyCleared && r.headersCleared ? "the stored key and the custom headers were" : r.keyCleared ? "the stored key was" : "the custom headers were") +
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
      var cancel = el("button", "cdbx-clear", "cancel");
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
      var cancel = el("button", "cdbx-clear", "cancel");
      cancel.type = "button";
      cancel.addEventListener("click", function () { form.remove(); });
      actions.appendChild(cancel);
      form.appendChild(actions);
      return form;
    }

    draw(state);
  }

  // --- Anthropic flag state, shared ----------------------------------------
  // What the Anthropic Features page and the Computer Use page's two flag rows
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
  // channels the Anthropic Features page uses (flagsRead / flagsSet /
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
    return {
      on: on,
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
    var list = el("div", "cdbx-list");
    var node = el("div", "cdbx-row");
    node.setAttribute("data-cdbx-cu-code", "1");
    var main = el("div", "cdbx-row-main");
    main.appendChild(el("div", "cdbx-id", "Computer Use in Code sessions"));
    main.appendChild(el("div", "cdbx-note",
      "Lets Code sessions on this computer use Computer Use where Anthropic has it switched on for chats only. There, " +
      "a Code session is refused with \"Computer use is not available here right now. The user's organization may have " +
      "turned it off ...\"."));
    main.appendChild(el("div", "cdbx-note",
      "On overrides two Anthropic rollout flags: " + CU_CODE_FLAGS[0] + " (Computer Use in the Code tab) and " +
      CU_CODE_FLAGS[1] + " (Computer Use on Linux). Off follows Anthropic. With it on, a Code session can see the " +
      "screen and control the apps you approve (any app while \"Ask before Computer Use controls an app\" is off). " +
      "Your organization's Computer use setting, the managed computerUseEnabled setting and that approval still apply."));
    main.appendChild(el("div", "cdbx-note",
      "Saved at once. The app reads its flags when it starts, about once an hour and when the account changes; from " +
      "that read on, the change also applies to Code sessions that are already open. Restart Claude Desktop to apply it now."));
    var stateLine = el("div", "cdbx-state", "Loading...");
    main.appendChild(stateLine);
    node.appendChild(main);

    var aside = el("div", "cdbx-row-aside");
    node.appendChild(aside);
    var restart = null;
    if (typeof api.appRelaunch === "function") {
      restart = restartButton();
      restart.classList.add("cdbx-hide");
      aside.appendChild(restart);
    }
    var clearBtn = el("button", "cdbx-clear cdbx-hide", "clear");
    clearBtn.type = "button";
    clearBtn.title = "Remove your overrides of these flags and follow Anthropic again";
    aside.appendChild(clearBtn);
    var toggle = el("button", "cdbx-switch");
    toggle.type = "button";
    toggle.setAttribute("role", "switch");
    toggle.setAttribute("aria-checked", "false");
    toggle.setAttribute("aria-label", "let Code sessions use Computer Use");
    toggle.disabled = true;
    aside.appendChild(toggle);
    list.appendChild(node);
    host.appendChild(list);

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
      toggle.setAttribute("aria-checked", st.on ? "true" : "false");
      toggle.disabled = !st.canToggle;
      toggle.title = st.canToggle ? ""
        : st.anyLocked ? "Edit claude-desktop-extra.jsonc to change this"
        : "Anthropic has this on for your account. To force a flag off, use the Anthropic page.";
      clearBtn.disabled = false;
      clearBtn.classList.toggle("cdbx-hide", !st.canClear);
      stateLine.textContent = st.line;
      if (restart) restart.classList.toggle("cdbx-hide", !(st.pending || (changed && !st.runningKnown)));
    }

    // One flag after the other. A failed write ends in a fresh read, so the row
    // shows what is really saved, and the toast names what is not.
    function write(ids, value) {
      var errors = [];
      toggle.disabled = true;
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
          }, function (err) { errors.push(id + ": " + (err && err.message ? err.message : String(err))); });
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
        node.classList.add("cdbx-flash");
        setTimeout(function () { node.classList.remove("cdbx-flash"); }, 700);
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
        list.remove();
        return;
      }
      if (failed(state) && /Linux only/.test(reason(state))) { list.remove(); return; }
      if (failed(state)) { stateLine.textContent = "Unavailable: " + reason(state); return; }
      take(state);
      sync();
      toggle.addEventListener("click", function () {
        if (toggle.disabled) return;
        if (st.on) write(st.toUnset, false);
        else write(st.toSet, true);
      });
      clearBtn.addEventListener("click", function () { if (!clearBtn.disabled) write(st.toUnset, false); });
    }, function (err) {
      stateLine.textContent = "Unavailable: " + (err && err.message ? err.message : String(err));
    });
    return list;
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
    var row = renderToggleRow(host, {
      section: "Options",
      // Under the Options heading renderCu draws.
      sharedSection: true,
      title: "Show the glow while Claude uses the computer",
      note: "A thin orange rim at the screen edge shows that Claude is using the computer; with Anthropic's drawn " +
        "cursor it also shows Claude's own arrow. X11 with a compositing manager shows Anthropic's glow; sway, " +
        "Hyprland, niri, Umbriel, other compositors served by wlroots-bridge, KDE Plasma and GNOME (Wayland) show it when the bundled bridge can draw it. A " +
        "KDE bridge without the glow overlay keeps drawing its own glow. Off: no glow, rim or drawn cursor; Computer Use itself " +
        "works the same. Applies from the next Computer Use task.",
      ariaLabel: "show the glow while Claude uses the computer",
      read: "cuGlowRead",
      write: "cuGlowSet",
      lockFile: "claude-desktop-extra.jsonc",
      // The downstream Windows build carries this page; its main side answers
      // "Linux only" and the row must not appear there.
      hideIf: function (res) { return failed(res) && /Linux only/.test(reason(res)); },
      isOn: function (res) {
        var on = res.enabled !== false;
        if (ctx && typeof ctx.setGlow === "function") ctx.setGlow(on);
        return on;
      },
      describe: function (on) {
        return on ? "on - the glow shows while Claude uses the computer" : "off - no glow, rim or drawn cursor";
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
    var main = row.host.querySelector(".cdbx-row-main");
    var state = main && main.querySelector(".cdbx-state");
    if (!main || !state) return row;
    var sess = el("div", "cdbx-note cdbx-hide");
    sess.setAttribute("data-cdbx-glow-session", "1");
    main.insertBefore(sess, state);
    ctx.watch(function (st) {
      var t = cusGlowLine(st);
      sess.textContent = t;
      sess.classList.toggle("cdbx-hide", !t);
    });
    return row;
  }

  function renderCuDrawnCursorRow(host, panel, ctx) {
    if (!api || typeof api.flagsRead !== "function" || typeof api.flagsSet !== "function" ||
        typeof api.flagsUnset !== "function") return;
    var id = CU_DRAWN_CURSOR_FLAG;
    var list = el("div", "cdbx-list");
    var node = el("div", "cdbx-row");
    node.setAttribute("data-cdbx-flag", id);
    var main = el("div", "cdbx-row-main");
    var title = el("div", "cdbx-id", "Drawn cursor in the glow");
    title.appendChild(el("span", "cdbx-exp", "Anthropic flag " + id));
    main.appendChild(title);
    main.appendChild(el("div", "cdbx-note",
      "Anthropic's GrowthBook flag " + id + ", not a switch of this package. While Claude uses the computer, the " +
      "glow also shows an arrow: the arrow glides to each click target before the real pointer follows - about " +
      "half a second per click - or jumps there at once when nobody is at the computer (no input of yours for 5 " +
      "minutes, or the screen locked). It shows wherever the glow is shown: X11 with a compositing manager, and sway, " +
      "Hyprland, niri, Umbriel, other compositors served by wlroots-bridge, KDE Plasma and GNOME (Wayland) when the bundled bridge draws the glow. It has none " +
      "on a background display, on X11 without a compositing manager, or with the glow switched off."));
    main.appendChild(el("div", "cdbx-note",
      "Saved at once. Overrides are re-read on every flag load (startup, about hourly, account changes), but most " +
      "flags are wired up while the app starts, so restart Claude Desktop to be sure a change applies. " +
      "Without an override the flag follows Anthropic's setting for your account."));
    var sessionNote = el("div", "cdbx-note cdbx-hide");
    sessionNote.setAttribute("data-cdbx-flag-session", "1");
    main.appendChild(sessionNote);
    var stateLine = el("div", "cdbx-state", "Loading...");
    main.appendChild(stateLine);
    node.appendChild(main);

    var aside = el("div", "cdbx-row-aside");
    node.appendChild(aside);
    var toggle = el("button", "cdbx-switch");
    toggle.type = "button";
    toggle.setAttribute("role", "switch");
    toggle.setAttribute("aria-checked", "false");
    toggle.setAttribute("aria-label", "Anthropic flag " + id + ": drawn cursor in the glow");
    toggle.disabled = true;
    aside.appendChild(toggle);
    var restart = null;
    if (typeof api.appRelaunch === "function") {
      restart = restartButton();
      restart.classList.add("cdbx-hide");
      aside.insertBefore(restart, toggle);
    }
    list.appendChild(node);
    host.appendChild(list);

    // Why this session shows no drawn cursor, if it does not: the glow switch
    // above is off, or the status block's session facts (what draws the glow
    // here; nothing new is detected on this page).
    var lastSt = null;
    function sessionWhy() {
      if (ctx && ctx.glowOn === false) {
        return "The drawn cursor needs the glow, which is off (Show the glow while Claude uses the computer, above).";
      }
      var s = lastSt && lastSt.screenshots;
      if (!s || typeof s !== "object") return "";
      var sess = typeof s.session === "string" && s.session ? s.session : "this session";
      if (s.glow === "kwin" || (s.kwin === true && !s.glow)) return "This session (" + sess + ") shows no drawn cursor: the KDE bridge draws its own glow, without one.";
      if (s.glow === "none") return "This session (" + sess + ") shows no drawn cursor: no glow is drawn here.";
      return "";
    }
    function syncSessionNote() {
      var t = sessionWhy();
      sessionNote.textContent = t;
      sessionNote.classList.toggle("cdbx-hide", !t);
    }
    if (ctx && typeof ctx.watch === "function") ctx.watch(function (st) { lastSt = st; syncSessionNote(); });
    if (ctx && typeof ctx.onGlow === "function") ctx.onGlow(syncSessionNote);

    function flash() {
      node.classList.add("cdbx-flash");
      setTimeout(function () { node.classList.remove("cdbx-flash"); }, 700);
    }
    function fail(prefix, err) {
      toast(prefix + (err && err.message ? err.message : String(err)), true);
    }

    Promise.all([
      typeof api.flagsCatalog === "function" ? api.flagsCatalog() : Promise.resolve(null),
      api.flagsRead()
    ]).then(function (both) {
      var catalog = both[0];
      var state = both[1];
      // A build that no longer knows this flag has nothing to show.
      if (catalog && !failed(catalog) && Array.isArray(catalog.entries) &&
          !catalog.entries.some(function (e) { return e && e.id === id; })) {
        list.remove();
        return;
      }
      // The downstream Windows build carries this page; its main side says so.
      if (failed(state) && /Linux only/.test(reason(state))) { list.remove(); return; }
      if (failed(state)) { stateLine.textContent = "Unavailable: " + reason(state); return; }

      var maps = gbFlagMaps(state);
      var has = function () { return Object.prototype.hasOwnProperty.call(maps.overrides, id); };
      var locked = Object.prototype.hasOwnProperty.call(maps.jsoncIds, id);
      var clearBtn = null;
      function sync() {
        var on = gbFlagIsOn(maps, id);
        toggle.setAttribute("aria-checked", on ? "true" : "false");
        stateLine.textContent = (on ? "on - " : "off - ") + gbFlagOrigin(maps, id);
        if (has() && !clearBtn) {
          clearBtn = el("button", "cdbx-clear", "clear");
          clearBtn.type = "button";
          clearBtn.title = "Remove this override and follow Anthropic again";
          clearBtn.addEventListener("click", function () {
            api.flagsUnset(id).then(function (res) {
              if (failed(res)) { toast("Could not clear " + id + ": " + reason(res), true); return; }
              delete maps.overrides[id];
              delete maps.effective[id];
              sync();
              flash();
              if (restart) restart.classList.remove("cdbx-hide");
              toast("Cleared the override for " + id + " - restart to pick it up");
            }, function (err) { fail("Could not clear " + id + ": ", err); });
          });
          aside.insertBefore(clearBtn, toggle);
        } else if (!has() && clearBtn) {
          clearBtn.remove();
          clearBtn = null;
        }
      }
      sync();
      if (locked) {
        toggle.title = "Edit claude-desktop-extra.jsonc to change this flag";
        return;
      }
      toggle.disabled = false;
      toggle.addEventListener("click", function () {
        if (toggle.disabled) return;
        var next = toggle.getAttribute("aria-checked") !== "true";
        toggle.disabled = true;
        api.flagsSet(id, next).then(function (res) {
          toggle.disabled = false;
          if (failed(res)) { toast("Could not save " + id + ": " + reason(res), true); return; }
          maps.overrides[id] = next;
          sync();
          flash();
          if (restart) restart.classList.remove("cdbx-hide");
          toast(id + " set to " + next + " - saved, restart to pick it up");
        }, function (err) { toggle.disabled = false; fail("Could not save " + id + ": ", err); });
      });
    }, function (err) {
      stateLine.textContent = "Unavailable: " + (err && err.message ? err.message : String(err));
    });
    return list;
  }

  // --- anthropic features panel --------------------------------------------
  // Anthropic's own GrowthBook flags. Nothing here applies live: the app reads
  // most of them once at startup, so this panel carries the restart notice the
  // Community Features panel does not need.

  function renderFlags(panel, target) {
    clear(panel);
    panel.appendChild(el("div", "cdbx-h1", "Anthropic Features"));

    panel.appendChild(el("div", "cdbx-sub",
      "Anthropic's GrowthBook feature flags, as observed being read by this build. " +
      "Flags already on for your account are switched on below; turning one off writes an explicit override."));

    var notice = el("div", "cdbx-notice");
    notice.appendChild(el("div", "cdbx-notice-title", "Changes here require a restart of Claude Desktop"));
    notice.appendChild(el("div", "cdbx-notice-body",
      "Overrides are saved immediately, but most flags are read once at startup. " +
      "Quitting Claude Desktop and reopening it from your desktop launcher is the cleanest way: " +
      "\"Restart now\" relaunches the app directly and so skips the launcher's systemd scope and environment."));
    var restart = restartButton();
    notice.appendChild(restart);
    panel.appendChild(notice);

    var status = el("div", "cdbx-empty", "Loading flags...");
    panel.appendChild(status);

    Promise.all([api.flagsCatalog(), api.flagsRead()]).then(function (both) {
      var catalog = both[0];
      var state = both[1];
      if (failed(catalog)) {
        status.className = "cdbx-error";
        status.textContent = "The flag catalog is unavailable: " + reason(catalog);
        return;
      }
      if (failed(state)) {
        status.className = "cdbx-error";
        status.textContent = "Flag state is unavailable: " + reason(state);
        return;
      }
      status.remove();

      var search = el("input", "cdbx-search");
      search.type = "search";
      search.placeholder = "Filter " + catalog.entries.length + " flags by id or description";
      panel.appendChild(search);
      focusFilter(search);

      var list = el("div", "cdbx-list");
      panel.appendChild(list);

      // Only the .jsonc is linked. It is the config file of this package - the one
      // a human edits, with the commented flag catalog in it, and whose flag ids
      // win over this page. The .json next to it is where the switches are
      // persisted, but that is internal bookkeeping: it exists so this page never
      // has to rewrite the commented file, and it is not a file to send anyone to.
      var paths = state.paths || {};
      if (paths.jsonc) {
        panel.appendChild(pathRow("Flags you set by hand here win over this page",
          paths.jsonc, cfgLocation(paths.jsonc)));
      }
      if (!state.storeSeen) {
        panel.appendChild(el("div", "cdbx-path",
          "The feature store has not loaded yet in this session, so the switches below show your saved overrides only."));
      }

      // The maps are shared by reference with the state helpers below, so a
      // write that updates `overrides` / `effective` here is what isOn() and
      // origin() read next.
      var maps = gbFlagMaps(state);
      var server = maps.server;
      var effective = maps.effective;
      var overrides = maps.overrides;
      var jsoncIds = maps.jsoncIds;
      var builtins = maps.builtins;

      function isOn(id) { return gbFlagIsOn(maps, id); }
      function origin(id) { return gbFlagOrigin(maps, id); }

      function row(entry) {
        var id = entry.id;
        var node = el("div", "cdbx-row");
        var main = el("div", "cdbx-row-main");
        main.appendChild(el("div", "cdbx-id", id));
        if (entry.note) main.appendChild(el("div", "cdbx-note" + (entry.warn ? " cdbx-warn" : ""), entry.note));
        var stateLine = el("div", "cdbx-state", origin(id));
        main.appendChild(stateLine);
        node.appendChild(main);

        var aside = el("div", "cdbx-row-aside");
        node.appendChild(aside);

        function flash() {
          node.classList.add("cdbx-flash");
          setTimeout(function () { node.classList.remove("cdbx-flash"); }, 700);
        }

        // Value-carrying flags are never switches: a bare true would replace a
        // server-provided number/string/object with something meaningless.
        if (entry.valueFlag) {
          var current = effective[id] || server[id];
          var text = current && current.value !== undefined
            ? JSON.stringify(current.value)
            : "not set";
          var chip = el("div", "cdbx-value", text);
          chip.title = text;
          aside.appendChild(chip);
          stateLine.textContent = origin(id) + " - value flag, read-only here";
          return node;
        }

        var lockedJsonc = Object.prototype.hasOwnProperty.call(jsoncIds, id);
        var toggle = el("button", "cdbx-switch");
        toggle.type = "button";
        toggle.setAttribute("role", "switch");
        toggle.setAttribute("aria-checked", isOn(id) ? "true" : "false");
        toggle.setAttribute("aria-label", "feature flag " + id);

        if (entry.warn) {
          toggle.disabled = true;
          toggle.title = entry.note;
          stateLine.textContent = origin(id) + " - locked by claude-desktop-extra";
        } else if (lockedJsonc) {
          toggle.disabled = true;
          toggle.title = "Edit claude-desktop-extra.jsonc to change this flag";
        }

        var clearBtn = null;
        function syncClear() {
          var has = Object.prototype.hasOwnProperty.call(overrides, id);
          if (has && !clearBtn) {
            clearBtn = el("button", "cdbx-clear", "clear");
            clearBtn.type = "button";
            clearBtn.title = "Remove this override and follow your account again";
            clearBtn.addEventListener("click", function () {
              api.flagsUnset(id).then(function (res) {
                if (failed(res)) { toast("Could not clear " + id + ": " + reason(res), true); return; }
                delete overrides[id];
                if (effective[id]) delete effective[id];
                toggle.setAttribute("aria-checked", isOn(id) ? "true" : "false");
                stateLine.textContent = origin(id);
                syncClear();
                flash();
                toast("Cleared the override for " + id + " - restart to pick it up");
              }, function (err) {
                toast("Could not clear " + id + ": " + (err && err.message ? err.message : String(err)), true);
              });
            });
            aside.insertBefore(clearBtn, toggle);
          } else if (!has && clearBtn) {
            clearBtn.remove();
            clearBtn = null;
          }
        }

        toggle.addEventListener("click", function () {
          if (toggle.disabled) return;
          var next = toggle.getAttribute("aria-checked") !== "true";
          toggle.disabled = true;
          api.flagsSet(id, next).then(function (res) {
            toggle.disabled = false;
            if (failed(res)) { toast("Could not save " + id + ": " + reason(res), true); return; }
            overrides[id] = next;
            toggle.setAttribute("aria-checked", next ? "true" : "false");
            stateLine.textContent = origin(id);
            syncClear();
            flash();
            toast(id + " set to " + next + " - saved, restart to pick it up");
          }, function (err) {
            toggle.disabled = false;
            toast("Could not save " + id + ": " + (err && err.message ? err.message : String(err)), true);
          });
        });

        aside.appendChild(toggle);
        syncClear();
        return node;
      }

      // Built-in Linux forces that are not in the catalog still deserve a row -
      // they are flags this package changes for you.
      var entries = catalog.entries.slice();
      var known = {};
      entries.forEach(function (entry) { known[entry.id] = 1; });
      Object.keys(builtins).forEach(function (id) {
        if (known[id]) return;
        entries.push({ id: id, note: "forced on by claude-desktop-extra on Linux", valueFlag: false, warn: "" });
      });

      function draw(filter) {
        clear(list);
        var needle = (filter || "").trim().toLowerCase();
        var shown = 0;
        entries.forEach(function (entry) {
          if (needle && entry.id.indexOf(needle) < 0 &&
              (entry.note || "").toLowerCase().indexOf(needle) < 0) return;
          shown++;
          list.appendChild(row(entry));
        });
        if (!shown) list.appendChild(el("div", "cdbx-empty", "No flag matches that filter."));
      }

      search.addEventListener("input", function () { draw(search.value); });
      var initFilter = (target && target.filter) ? String(target.filter) : "";
      if (initFilter) search.value = initFilter;
      draw(initFilter);
      if (target && target.rowTitle) {
        setTimeout(function () { flashRowByTitle(panel, target.rowTitle); }, 0);
      }
    }, function (err) {
      status.className = "cdbx-error";
      status.textContent = "Flags are unavailable: " + (err && err.message ? err.message : String(err));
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
    clear(panel);
    panel.appendChild(el("div", "cdbx-h1", "Deployment"));
    panel.appendChild(el("div", "cdbx-sub",
      "Personal claude.ai (1P) or your own inference backend (3P) - Bedrock, Vertex AI, Azure AI Foundry " +
      "or any Anthropic-compatible gateway. Both the switch and the values below are written to this " +
      "profile's own config directory, so no root and no enterprise policy file is needed."));

    if (!api || typeof api.deployRead !== "function") {
      panel.appendChild(el("div", "cdbx-error",
        "This build's preload does not expose the deployment bridge - reinstall to pick it up."));
      return;
    }

    var status = el("div", "cdbx-empty", "Reading the deployment configuration...");
    panel.appendChild(status);

    api.deployRead().then(function (state) {
      if (failed(state)) {
        status.className = "cdbx-error";
        status.textContent = "The deployment configuration is unavailable: " + reason(state);
        return;
      }
      status.remove();
      drawDeploy(panel, state, target);
    }, function (err) {
      status.className = "cdbx-error";
      status.textContent = "The deployment configuration is unavailable: " +
        (err && err.message ? err.message : String(err));
    });
  }

  function drawDeploy(panel, state, target) {
    var values = (state.local && state.local.values) || {};
    var expected = state.expected;

    // --- mode card ---------------------------------------------------------
    var card = el("div", "cdbx-mode");
    var live = el("div", "cdbx-mode-live");
    live.appendChild(el("div", "cdbx-mode-now", "Running now: " + modeName(state.running)));
    live.appendChild(el("div", "cdbx-mode-path", state.paths.userData));
    card.appendChild(live);

    // Undoing the mode choice itself: the same "clear" the Anthropic Features panel offers
    // for a flag override, and the same value upstream's own setDeploymentMode
    // takes. Without it, one click on 1P or 3P is permanent - the key stays in
    // the file forever and keeps overriding the stored configuration.
    var modeClear = el("button", "cdbx-clear", "clear");
    modeClear.type = "button";
    modeClear.title = "Forget the saved choice and let the stored configuration decide again";
    card.appendChild(modeClear);

    var seg = el("div", "cdbx-seg");
    seg.setAttribute("role", "group");
    seg.setAttribute("aria-label", "deployment mode");
    var segButtons = {};
    ["1p", "3p"].forEach(function (mode) {
      var b = el("button", "cdbx-seg-b", MODE_SHORT[mode]);
      b.type = "button";
      b.title = modeName(mode);
      b.setAttribute("aria-pressed", expected === mode ? "true" : "false");
      seg.appendChild(b);
      segButtons[mode] = b;
    });
    card.appendChild(seg);
    panel.appendChild(card);

    var nextLine = el("div", "cdbx-state");
    panel.appendChild(nextLine);

    // The restart bar: shown only while the persisted choice and the running
    // session disagree, which is the only moment it means anything.
    var notice = el("div", "cdbx-notice cdbx-info cdbx-hide");
    notice.appendChild(el("div", "cdbx-notice-title", "Restart Claude Desktop to switch"));
    notice.appendChild(el("div", "cdbx-notice-body",
      "The mode is chosen at startup, before any window exists. Quitting and reopening from your " +
      "desktop launcher is the cleanest way: \"Restart now\" relaunches the app directly and so skips " +
      "the launcher's systemd scope and environment."));
    var restart = restartButton();
    notice.appendChild(restart);
    panel.appendChild(notice);

    function syncMode() {
      Object.keys(segButtons).forEach(function (mode) {
        segButtons[mode].setAttribute("aria-pressed", expected === mode ? "true" : "false");
      });
      var from = state.source === "managed" ? "the managed policy file"
        : state.source === "local" ? "the stored configuration"
        : "no stored configuration";
      nextLine.textContent = "Next start: " + modeName(expected) + " - decided from " + from +
        (state.persisted ? " and the saved deploymentMode \"" + state.persisted + "\"" : "");
      if (expected === state.running) notice.classList.add("cdbx-hide");
      else notice.classList.remove("cdbx-hide");
      // Nothing saved, nothing to clear - and with an enterprise policy forcing
      // 3P the key would not be read anyway.
      if (state.persisted && !state.locksSignIn) modeClear.classList.remove("cdbx-hide");
      else modeClear.classList.add("cdbx-hide");
    }
    syncMode();

    modeClear.addEventListener("click", function () {
      modeClear.disabled = true;
      api.deployMode("clear").then(function (res) {
        modeClear.disabled = false;
        if (failed(res)) { toast("Could not clear the saved mode: " + reason(res), true); return; }
        state.persisted = null;
        expected = res.expected || expected;
        syncMode();
        toast("The saved mode choice is gone - the stored configuration decides again");
      }, function (err) {
        modeClear.disabled = false;
        toast("Could not clear the saved mode: " +
          (err && err.message ? err.message : String(err)), true);
      });
    });

    Object.keys(segButtons).forEach(function (mode) {
      segButtons[mode].addEventListener("click", function () {
        if (expected === mode) return;
        segButtons[mode].disabled = true;
        api.deployMode(mode).then(function (res) {
          segButtons[mode].disabled = false;
          if (failed(res)) { toast(reason(res), true); return; }
          expected = res.expected || mode;
          state.persisted = mode;
          syncMode();
          toast(expected === state.running
            ? "Back to " + modeName(expected) + " - no restart needed"
            : modeName(expected) + " selected - restart to switch");
        }, function (err) {
          segButtons[mode].disabled = false;
          toast("Could not switch mode: " + (err && err.message ? err.message : String(err)), true);
        });
      });
    });

    // --- where the configuration comes from --------------------------------
    var managed = state.managed || {};
    if (managed.present && managed.usable) {
      var box = el("div", "cdbx-notice cdbx-info");
      box.appendChild(el("div", "cdbx-notice-title", "A managed policy file is active"));
      box.appendChild(el("div", "cdbx-notice-body",
        state.paths.etcFile + " is valid and replaces the local configuration entirely" +
        (managed.provider ? " (provider: " + managed.provider + ")" : "") + ". " +
        (managed.locksSignIn
          ? "It also pins third-party mode, so this machine cannot be switched to 1P."
          : managed.policyMode === "1p"
            ? "It also sets Claude.ai only, so third-party mode stays off; the values below are read-only while it is in place."
            : "You can still switch to 1P above; the values below are read-only while it is in place.")));
      panel.appendChild(box);
    } else if (managed.present) {
      var warn = el("div", "cdbx-notice");
      warn.appendChild(el("div", "cdbx-notice-title", "The managed policy file is being ignored"));
      warn.appendChild(el("div", "cdbx-notice-body",
        state.paths.etcFile + " " + (managed.error || "could not be read") +
        ". The local configuration below is used instead."));
      panel.appendChild(warn);
    }

    // The stored configurations upstream's own 3P Setup keeps. Applying none is
    // the non-destructive way out of 3P: every entry file stays on disk.
    var entries = (state.local && state.local.entries) || [];
    if (entries.length) {
      var pick = el("div", "cdbx-row");
      var pickMain = el("div", "cdbx-row-main");
      pickMain.appendChild(el("div", "cdbx-label", "Active configuration"));
      pickMain.appendChild(el("div", "cdbx-note",
        "The stored third-party configurations of this profile. \"None\" leaves them on disk and boots 1P."));
      pick.appendChild(pickMain);
      var pickAside = el("div", "cdbx-row-aside");
      var select = el("select", "cdbx-select");
      var none = el("option", "", "None");
      none.value = "";
      select.appendChild(none);
      entries.forEach(function (e) {
        var opt = el("option", "", (e.name || "unnamed") + " (" + e.id.slice(0, 8) + ")");
        opt.value = e.id;
        select.appendChild(opt);
      });
      select.value = state.local.appliedId || "";
      select.addEventListener("change", function () {
        select.disabled = true;
        api.deployApply(select.value).then(function (res) {
          select.disabled = false;
          if (failed(res)) {
            select.value = state.local.appliedId || "";
            toast("Could not change the active configuration: " + reason(res), true);
            return;
          }
          toast("Active configuration changed - reloading the panel");
          renderDeploy(panel);
        }, function (err) {
          select.disabled = false;
          toast("Could not change the active configuration: " +
            (err && err.message ? err.message : String(err)), true);
        });
      });
      pickAside.appendChild(select);
      pick.appendChild(pickAside);
      var pickHost = el("div", "cdbx-list");
      pickHost.appendChild(pick);
      panel.appendChild(pickHost);
    }

    // --- the key editor ----------------------------------------------------
    var head = el("div", "cdbx-sec-h");
    head.appendChild(el("span", "cdbx-sec-t", "Third-party configuration"));
    var setCount = el("span", "cdbx-sec-n", "0");
    head.appendChild(setCount);

    // The batch undo. Per-key chips only exist on keys that ARE set, so without
    // this there is no way back from a handful of accidental toggles other than
    // finding each one again. Two clicks, because it does throw away real work.
    var clearAll = el("button", "cdbx-clear cdbx-sec-act", "clear all");
    clearAll.type = "button";
    clearAll.title = "Remove every key from this configuration - the file and its name stay";
    var armed = null;
    function disarm() {
      if (armed) { clearTimeout(armed); armed = null; }
      clearAll.textContent = "clear all";
      clearAll.classList.remove("cdbx-armed");
    }
    function syncSetCount() {
      var n = Object.keys(values).length;
      setCount.textContent = String(n) + " set";
      if (n && state.editable) clearAll.classList.remove("cdbx-hide");
      else { clearAll.classList.add("cdbx-hide"); disarm(); }
    }
    clearAll.addEventListener("click", function () {
      if (!armed) {
        clearAll.textContent = "click again to clear " + Object.keys(values).length + " keys";
        clearAll.classList.add("cdbx-armed");
        armed = setTimeout(disarm, 5000);
        return;
      }
      disarm();
      clearAll.disabled = true;
      api.deployClear().then(function (res) {
        clearAll.disabled = false;
        if (failed(res)) { toast("Nothing was cleared: " + reason(res), true); return; }
        toast(res.cleared
          ? "Cleared " + res.cleared + " key(s) - the configuration is empty again"
          : "There was nothing to clear");
        renderDeploy(panel);
      }, function (err) {
        clearAll.disabled = false;
        toast("Nothing was cleared: " + (err && err.message ? err.message : String(err)), true);
      });
    });
    head.appendChild(clearAll);
    panel.appendChild(head);
    panel.appendChild(el("div", "cdbx-sub",
      "The keys of the managed-settings schema this build accepts. A key you leave untouched " +
      "is simply absent from the file, and Claude Desktop " +
      "then uses its own default. Values are saved as you change them; the app reads them at startup."));

    var tools = el("div", "cdbx-tools");
    var search = el("input", "cdbx-search cdbx-search-inline");
    search.type = "search";
    search.placeholder = "Filter keys";
    tools.appendChild(search);
    focusFilter(search);
    var allBox = el("label", "cdbx-check");
    var allInput = el("input");
    allInput.type = "checkbox";
    allBox.appendChild(allInput);
    allBox.appendChild(el("span", "", "Show keys for every provider"));
    tools.appendChild(allBox);
    panel.appendChild(tools);

    var host = el("div", "cdbx-sections");
    panel.appendChild(host);

    var readOnly = !state.editable;

    function currentProvider() {
      return values.inferenceProvider || (managed.usable ? managed.provider : null);
    }

    function rowNote(entry, value) {
      if (entry.lock) return "read-only: " + entry.lock;
      if (readOnly) return "read-only while the managed policy file is active";
      if (isSet(value)) {
        if (entry.kind === "secret") return "stored - type a new value to replace it";
        return "set in this configuration";
      }
      var bits = ["not set"];
      if (entry.dflt !== undefined) bits.push("Claude Desktop default: " + JSON.stringify(entry.dflt));
      return bits.join(" - ");
    }

    // The Ollama line under "Gateway base URL" (issue #377): asked of the main
    // side when the panel opens, when that key or the provider is saved, and
    // on "check again". Main reads the address itself and asks only a gateway
    // on this machine; the answer is kept here, so redrawing the rows (the
    // filter box) does not ask again.
    var ollamaRes = null, ollamaSeq = 0, ollamaMain = null;
    function ollamaApplies() {
      return currentProvider() === "gateway" && typeof api.deployOllama === "function";
    }
    function paintOllama() {
      if (!ollamaMain) return;
      var old = ollamaMain.querySelector(".cdbx-deploy-ollama");
      if (old) old.remove();
      var t = deployOllamaText(ollamaRes);
      if (!t) return;
      var line = el("div", "cdbx-note cdbx-deploy-ollama" + (t.bad ? " cdbx-warn" : ""), t.text);
      var again = el("button", "cdbx-clear", "check again");
      again.type = "button";
      again.title = "Ask the Ollama server at this address again";
      again.addEventListener("click", function () { again.disabled = true; probeOllama(); });
      line.appendChild(again);
      ollamaMain.appendChild(line);
    }
    function probeOllama() {
      var seq = ++ollamaSeq;
      if (!ollamaApplies()) { ollamaRes = null; paintOllama(); return; }
      api.deployOllama().then(function (r) {
        if (seq !== ollamaSeq) return;
        ollamaRes = !failed(r) && r && r.ollama ? r.ollama : null;
        paintOllama();
      }, function () {
        if (seq !== ollamaSeq) return;
        ollamaRes = null;
        paintOllama();
      });
    }

    // One row per key. Every control commits through the same save(), so the
    // state line, the clear chip and the restart bar stay in sync however the
    // value was edited.
    function keyRow(entry) {
      var value = values[entry.key];
      var node = el("div", "cdbx-row");
      var main = el("div", "cdbx-row-main");
      var head2 = el("div", "cdbx-label");
      head2.appendChild(el("span", "", entry.label));
      if (entry.scope === "3p") head2.appendChild(el("span", "cdbx-tag", "3P"));
      else if (entry.scope === "1p") head2.appendChild(el("span", "cdbx-tag", "1P"));
      else head2.appendChild(el("span", "cdbx-tag", "1P + 3P"));
      main.appendChild(head2);
      main.appendChild(el("div", "cdbx-id", entry.key));
      if (entry.note) main.appendChild(el("div", "cdbx-note", entry.note));
      var stateLine = el("div", "cdbx-state", rowNote(entry, value));
      main.appendChild(stateLine);
      node.appendChild(main);

      var aside = el("div", "cdbx-row-aside");
      node.appendChild(aside);

      var clearBtn = null;
      var control = null;

      function flash() {
        node.classList.add("cdbx-flash");
        setTimeout(function () { node.classList.remove("cdbx-flash"); }, 700);
      }

      function syncClear() {
        var has = isSet(values[entry.key]);
        if (has && !clearBtn && !readOnly && !entry.lock) {
          clearBtn = el("button", "cdbx-clear", "clear");
          clearBtn.type = "button";
          clearBtn.title = "Remove this key from the configuration file";
          clearBtn.addEventListener("click", function () { save(null); });
          aside.insertBefore(clearBtn, aside.firstChild);
        } else if ((!has || readOnly) && clearBtn) {
          clearBtn.remove();
          clearBtn = null;
        }
      }

      function save(next) {
        if (readOnly || entry.lock) return;
        api.deploySet(entry.key, next).then(function (res) {
          if (failed(res)) {
            toast("Could not save " + entry.key + ": " + reason(res), true);
            paint();
            return;
          }
          if (res.unchanged) return;
          if (res.value === null || res.value === undefined) delete values[entry.key];
          else values[entry.key] = res.value;
          if (res.expected) { expected = res.expected; state.persisted = res.persisted; syncMode(); }
          if (res.source) state.source = res.source;
          paint();
          syncClear();
          syncSetCount();
          flash();
          // Only the provider changes which rows belong on screen; redrawing on
          // every other save would tear down the row being edited.
          if (entry.key === "inferenceProvider") draw(search.value);
          // A new address or provider: the old answer is not shown under it
          // while the new one is asked.
          if (entry.key === "inferenceProvider" || entry.key === "inferenceGatewayBaseUrl") {
            ollamaRes = null;
            paintOllama();
            probeOllama();
          }
          toast(entry.key + (isSet(values[entry.key]) ? " saved" : " removed") + " - restart to apply");
        }, function (err) {
          toast("Could not save " + entry.key + ": " +
            (err && err.message ? err.message : String(err)), true);
        });
      }

      // Repaint a control from `values` after a rejected write.
      function paint() {
        var v = values[entry.key];
        stateLine.textContent = rowNote(entry, v);
        if (!control) return;
        if (entry.kind === "bool") control.setAttribute("aria-checked", v === true ? "true" : "false");
        else if (entry.kind === "secret") {
          // The field itself never holds the credential; only the placeholder
          // says whether one is stored, so it has to follow.
          control.value = "";
          control.placeholder = isSet(v) ? "stored - type to replace" : "not set";
        } else control.value = showValue(entry, v);
      }

      if (entry.kind === "bool") {
        control = el("button", "cdbx-switch");
        control.type = "button";
        control.setAttribute("role", "switch");
        control.setAttribute("aria-checked", value === true ? "true" : "false");
        control.setAttribute("aria-label", entry.key);
        control.disabled = readOnly || !!entry.lock;
        control.addEventListener("click", function () {
          if (control.disabled) return;
          save(control.getAttribute("aria-checked") !== "true");
        });
        aside.appendChild(control);
      } else if (entry.kind === "enum") {
        control = el("select", "cdbx-select");
        var empty = el("option", "", "not set");
        empty.value = "";
        control.appendChild(empty);
        entry.options.forEach(function (o) {
          var opt = el("option", "", o);
          opt.value = o;
          control.appendChild(opt);
        });
        if (isSet(value) && entry.options.indexOf(String(value)) < 0) {
          // A stored value the catalog does not list (an old list, or a value written by hand):
          // show it instead of a blank select, so the user sees what is stored and can replace it.
          var stale = el("option", "", String(value) + " (not accepted by this build)");
          stale.value = String(value);
          control.appendChild(stale);
        }
        control.value = isSet(value) ? String(value) : "";
        control.disabled = readOnly || !!entry.lock;
        control.addEventListener("change", function () { save(control.value || null); });
        aside.appendChild(control);
      } else if (entry.kind === "lines" || entry.kind === "models" || entry.kind === "json") {
        control = el("textarea", "cdbx-area");
        control.rows = entry.kind === "json" ? 4 : 3;
        control.spellcheck = false;
        control.value = showValue(entry, value);
        control.placeholder = entry.kind === "json" ? "{ }" : "one entry per line";
        control.disabled = readOnly || !!entry.lock;
        var saveBtn = el("button", "cdbx-clear", "save");
        saveBtn.type = "button";
        saveBtn.disabled = true;
        control.addEventListener("input", function () {
          saveBtn.disabled = control.value === showValue(entry, values[entry.key]);
        });
        saveBtn.addEventListener("click", function () {
          saveBtn.disabled = true;
          save(control.value.trim() ? control.value : null);
        });
        var wrap = el("div", "cdbx-areawrap");
        wrap.appendChild(control);
        if (!readOnly && !entry.lock) wrap.appendChild(saveBtn);
        node.appendChild(wrap);
        node.classList.add("cdbx-row-wide");
      } else {
        control = el("input", "cdbx-input");
        control.type = entry.kind === "secret" ? "password"
          : (entry.kind === "int" || entry.kind === "num" ? "number" : "text");
        if (entry.kind === "num") control.step = "any";
        if (entry.kind === "secret") {
          control.value = "";
          control.placeholder = isSet(value) ? "stored - type to replace" : "not set";
          control.autocomplete = "off";
        } else {
          control.value = showValue(entry, value);
          control.placeholder = entry.dflt !== undefined ? String(entry.dflt) : "not set";
        }
        control.disabled = readOnly || !!entry.lock;
        var commit = function () {
          var raw = control.value.trim();
          if (entry.kind === "secret") {
            if (!raw) return;                       // empty means "keep it"
            save(raw);
            control.value = "";
            return;
          }
          if (raw === showValue(entry, values[entry.key])) return;
          save(raw || null);
        };
        control.addEventListener("blur", commit);
        control.addEventListener("keydown", function (ev) {
          if (ev.key === "Enter") { ev.preventDefault(); commit(); }
        });
        aside.appendChild(control);
      }

      syncClear();
      if (entry.key === "inferenceGatewayBaseUrl") { ollamaMain = main; paintOllama(); }
      return node;
    }

    // Provider-specific keys stay out of the way until they apply, which is what
    // keeps a gateway setup from scrolling past thirty Bedrock and Vertex fields.
    function visible(entry, needle) {
      if (needle) {
        return entry.key.toLowerCase().indexOf(needle) >= 0 ||
          entry.label.toLowerCase().indexOf(needle) >= 0 ||
          (entry.note || "").toLowerCase().indexOf(needle) >= 0;
      }
      if (!entry.only) return true;
      if (allInput.checked) return true;
      if (isSet(values[entry.key])) return true;
      return entry.only === currentProvider();
    }

    function draw(filter) {
      clear(host);
      var needle = (filter || "").trim().toLowerCase();
      var shown = 0;
      state.groups.forEach(function (group) {
        var rows = state.keys.filter(function (entry) {
          return entry.group === group.key && visible(entry, needle);
        });
        if (!rows.length) return;
        var h = el("div", "cdbx-sec-h");
        h.appendChild(el("span", "cdbx-sec-t", group.label));
        h.appendChild(el("span", "cdbx-sec-n", String(rows.length)));
        host.appendChild(h);
        var list = el("div", "cdbx-list");
        rows.forEach(function (entry) { list.appendChild(keyRow(entry)); });
        host.appendChild(list);
        shown += rows.length;
      });
      if (!shown) host.appendChild(el("div", "cdbx-empty", "No configuration key matches that filter."));
    }

    search.addEventListener("input", function () { draw(search.value); });
    allInput.addEventListener("change", function () { draw(search.value); });
    var initFilter = (target && target.filter) ? String(target.filter) : "";
    if (initFilter) {
      search.value = initFilter;
      allInput.checked = true;
    }
    draw(initFilter);
    syncSetCount();
    probeOllama();

    // --- raw file + paths --------------------------------------------------
    var rawHead = el("div", "cdbx-sec-h");
    rawHead.appendChild(el("span", "cdbx-sec-t", "The file itself"));
    panel.appendChild(rawHead);

    var rawToggle = el("button", "cdbx-btn", "Show the configuration file");
    rawToggle.type = "button";
    panel.appendChild(rawToggle);
    var rawBox = el("div", "cdbx-rawbox cdbx-hide");
    panel.appendChild(rawBox);

    var rawOpen = false;
    rawToggle.addEventListener("click", function () {
      rawOpen = !rawOpen;
      rawToggle.textContent = rawOpen ? "Hide the configuration file" : "Show the configuration file";
      if (!rawOpen) { rawBox.classList.add("cdbx-hide"); return; }
      rawBox.classList.remove("cdbx-hide");
      clear(rawBox);
      var loading = el("div", "cdbx-empty", "Reading...");
      rawBox.appendChild(loading);
      api.deployRaw().then(function (res) {
        clear(rawBox);
        if (failed(res)) {
          rawBox.appendChild(el("div", "cdbx-error", "Could not read the file: " + reason(res)));
          return;
        }
        var area = el("textarea", "cdbx-area cdbx-area-tall");
        area.rows = 14;
        area.spellcheck = false;
        area.value = res.text;
        area.disabled = !res.editable;
        rawBox.appendChild(area);
        rawBox.appendChild(el("div", "cdbx-note",
          "Exactly what Claude Desktop reads, except that stored secrets show as \"" +
          state.keepToken + "\" and are written back unchanged. An unknown key is rejected rather than " +
          "silently dropped: the same key would make a managed policy file be ignored whole."));
        if (res.editable) {
          var saveRaw = el("button", "cdbx-btn", "Save the file");
          saveRaw.type = "button";
          saveRaw.addEventListener("click", function () {
            saveRaw.disabled = true;
            api.deploySaveRaw(area.value).then(function (r) {
              saveRaw.disabled = false;
              if (failed(r)) { toast("Not saved: " + reason(r), true); return; }
              toast("Configuration file saved - reloading the panel");
              renderDeploy(panel);
            }, function (err) {
              saveRaw.disabled = false;
              toast("Not saved: " + (err && err.message ? err.message : String(err)), true);
            });
          });
          rawBox.appendChild(saveRaw);
        }
      }, function (err) {
        clear(rawBox);
        rawBox.appendChild(el("div", "cdbx-error",
          "Could not read the file: " + (err && err.message ? err.message : String(err))));
      });
    });

    panel.appendChild(pathRow("Configuration",
      state.local.file || state.paths.libDir, "deploy-config"));
    panel.appendChild(pathRow("Deployment mode", state.paths.modeFile, "deploy-mode"));
    panel.appendChild(pathRow("Managed policy" + (managed.present ? "" : " (absent)"),
      state.paths.etcFile, "managed"));

    if (state.local && state.local.unknown && state.local.unknown.length) {
      panel.appendChild(el("div", "cdbx-path",
        "Keys in the file this build does not know and therefore ignores: " +
        state.local.unknown.join(", ")));
    }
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
      if (act.globalOnly) return "This desktop has no Global keys for apps; bind the command below in your compositor.";
      return "Global registration unavailable in this Wayland compositor; works in-app or via the compositor command below.";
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

  // The section "Quick write keys": three rows, whatever serves this desktop. All
  // sentences are main's (holdState in js/custom_shortcuts_main.js).
  function drawHoldKeys(box, hk, notifyRecording, redraw) {
    clear(box);
    if (!hk) return;
    var head = el("div", "cdbx-sec-h");
    head.appendChild(el("span", "cdbx-sec-t", "Quick write keys"));
    box.appendChild(head);
    if (hk.line) box.appendChild(el("div", "cdbx-note cdbx-sc-hold-line", hk.line));
    var rows = Array.isArray(hk.rows) ? hk.rows : [];
    if (!rows.length) return;

    var list = el("div", "cdbx-list");
    rows.forEach(function (item) { list.appendChild(holdRow(item, hk, notifyRecording, redraw)); });
    box.appendChild(list);

    if (hk.confirm && hk.editable && (hk.dirty || hk.asking || hk.message)) {
      var bar = el("div", "cdbx-sc-foot cdbx-sc-hold-bar");
      if (hk.dirty || hk.asking) {
        var btn = el("button", "cdbx-btn cdbx-sc-hold-apply", hk.asking ? "Waiting for " + hk.desktop + "'s window..." : "Apply (" + hk.desktop + " asks once)");
        btn.type = "button";
        if (hk.asking) btn.setAttribute("aria-disabled", "true");
        btn.addEventListener("click", function () {
          if (btn.getAttribute("aria-disabled") === "true") return;
          btn.setAttribute("aria-disabled", "true");
          api.customShortcutsHoldApply().then(redraw, function (err) { redraw({ ok: false, error: (err && err.message) || String(err) }); });
        });
        bar.appendChild(btn);
      }
      var said = el("span", "cdbx-state", hk.message && !hk.asking ? hk.message.text : "");
      said.setAttribute("role", "status");
      bar.appendChild(said);
      box.appendChild(bar);
    }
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

  function holdRow(item, hk, notifyRecording, redraw) {
    var row = el("div", "cdbx-row cdbx-sc-row cdbx-sc-hold");
    row.setAttribute("data-sc-action", "hold-" + item.id);
    var main = el("div", "cdbx-row-main");
    main.appendChild(el("div", "cdbx-id", item.title + (item.locked ? " (locked in .jsonc)" : "")));
    if (item.note) main.appendChild(el("div", "cdbx-note", item.note));
    var feedback = el("div", "cdbx-sc-err", item.error || "");
    feedback.id = "cdbx-sc-hold-err-" + item.id;
    feedback.setAttribute("role", "status");
    if (!item.error) feedback.style.display = "none";
    main.appendChild(feedback);
    row.appendChild(main);

    var aside = el("div", "cdbx-row-aside cdbx-sc-controls");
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
    pill.addEventListener("blur", function () { if (!busy) stop(); });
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
    aside.appendChild(pill);
    row.appendChild(aside);
    return row;
  }

  function renderShortcuts(panel, target) {
    clear(panel);
    panel.appendChild(el("div", "cdbx-h1", "Custom Shortcuts"));
    panel.appendChild(el("div", "cdbx-sub",
      "Assign custom keyboard shortcuts for Voice mode, Read Aloud, Send now on queued messages, cancelling Quick write, and stopping Computer Use, and choose the keys you hold for Quick write. Separate from Claude Desktop's " +
      "built-in Desktop app shortcuts so upstream defaults and custom Linux extras stay independent."));

    if (!api || typeof api.customShortcutsRead !== "function") {
      panel.appendChild(el("div", "cdbx-error",
        "This build's preload does not expose the custom shortcuts bridge - reinstall to pick it up."));
      return;
    }

    var status = el("div", "cdbx-empty", "Loading custom shortcuts...");
    panel.appendChild(status);
    var host = el("div", "cdbx-shortcuts-host");
    panel.appendChild(host);

    // Quick write's own rows: drawn from every answer, and again by themselves while
    // the desktop asks the user about the keys.
    var holdBox = el("div", "cdbx-sc-hold-host"), holdTimer = null;
    function drawHold(hk, focusId) {
      if (holdTimer) { clearTimeout(holdTimer); holdTimer = null; }
      var at = document.activeElement && holdBox.contains(document.activeElement) ? document.activeElement.closest("[data-sc-action]") : null;
      var id = focusId ? "hold-" + focusId : at && at.getAttribute("data-sc-action");
      drawHoldKeys(holdBox, hk, notifyRecording, function (res, rowId) {
        if (failed(res)) { toast("Quick write keys: " + reason(res), true); readHold(); return; }
        // Also Reset and the other actions depend on them.
        draw(res);
        var again = holdBox.querySelector('[data-sc-action="hold-' + rowId + '"] .cdbx-sc-pill[tabindex="0"]');
        if (again) try { again.focus({ preventScroll: true }); } catch (e) {}
      });
      var back = id ? holdBox.querySelector('[data-sc-action="' + id + '"] .cdbx-sc-pill[tabindex="0"]') : null;
      if (back) try { back.focus({ preventScroll: true }); } catch (e) {}
      if (hk && hk.asking) holdTimer = setTimeout(readHold, 1000);
    }
    function readHold() {
      holdTimer = null;
      if (!holdBox.isConnected || typeof api.customShortcutsHoldRead !== "function") return;
      // Not under the user's hands.
      if (holdBox.querySelector(".cdbx-sc-recording")) return;
      api.customShortcutsHoldRead().then(function (res) {
        if (!failed(res) && holdBox.isConnected && !holdBox.querySelector(".cdbx-sc-recording")) drawHold(res.holdKeys);
      }, function () {});
    }

    function notifyRecording(active) {
      if (typeof api.customShortcutsRecording === "function") {
        api.customShortcutsRecording(active === true).catch(function () {});
      }
    }

    function draw(state) {
      clear(host);
      var actions = Array.isArray(state.actions) ? state.actions : [];
      var sess = state.session || {};
      var cliFlag = state.cliFlag || "--trigger-shortcut";

      // 1. Master switch card
      var stHead = el("div", "cdbx-sec-h");
      stHead.appendChild(el("span", "cdbx-sec-t", "Status"));
      host.appendChild(stHead);

      var stList = el("div", "cdbx-list");
      var stRow = el("div", "cdbx-row cdbx-sc-status");
      var stMain = el("div", "cdbx-row-main");
      stMain.appendChild(el("div", "cdbx-id", "Enable custom shortcuts"));
      var stLine = el("div", "cdbx-state");
      var bound = typeof state.boundCount === "number" ? state.boundCount : 0;
      if (state.enabled) {
        stLine.textContent = bound
          ? "On - " + bound + " shortcut" + (bound === 1 ? "" : "s") + " active"
          : "On - click a shortcut pill below and press a key combination";
      } else {
        stLine.textContent = bound
          ? "Off - " + bound + " shortcut" + (bound === 1 ? "" : "s") + " saved (toggle on or assign a key to activate)"
          : "Off - unbound by default; upstream shortcuts stay untouched";
      }
      if (state.enabledLocked) stLine.textContent += " (set in claude-desktop-extra.jsonc)";
      stMain.appendChild(stLine);
      stRow.appendChild(stMain);

      var stAside = el("div", "cdbx-row-aside");
      var flip = el("button", "cdbx-switch cdbx-sc-switch");
      flip.type = "button";
      flip.setAttribute("role", "switch");
      flip.setAttribute("aria-checked", state.enabled ? "true" : "false");
      flip.setAttribute("aria-label", "enable custom keyboard shortcuts");
      flip.disabled = !!state.enabledLocked;
      if (state.enabledLocked) flip.title = "Edit claude-desktop-extra.jsonc to change this";
      flip.addEventListener("click", function () {
        if (flip.disabled || typeof api.customShortcutsSet !== "function") return;
        flip.disabled = true;
        api.customShortcutsSet(!state.enabled).then(function (res) {
          if (failed(res)) {
            flip.disabled = false;
            toast("Could not change custom shortcuts: " + reason(res), true);
            return;
          }
          toast(res.enabled ? "Custom shortcuts on" : "Custom shortcuts off");
          draw(res);
        }, function (err) {
          flip.disabled = false;
          toast("Could not change custom shortcuts: " + (err && err.message ? err.message : String(err)), true);
        });
      });
      stAside.appendChild(flip);
      stRow.appendChild(stAside);
      stList.appendChild(stRow);
      host.appendChild(stList);

      // 2. Shortcut actions
      var actHead = el("div", "cdbx-sec-h");
      actHead.appendChild(el("span", "cdbx-sec-t", "Actions"));
      actHead.appendChild(el("span", "cdbx-sec-n", actions.length + " action" + (actions.length === 1 ? "" : "s")));
      host.appendChild(actHead);

      var actList = el("div", "cdbx-list");
      actions.forEach(function (act) {
        var row = el("div", "cdbx-row cdbx-sc-row");
        row.setAttribute("data-sc-action", act.id);
        var main = el("div", "cdbx-row-main");
        var titleText = act.title + (act.locked ? " (locked in .jsonc)" : "");
        main.appendChild(el("div", "cdbx-id", titleText));
        if (act.description) main.appendChild(el("div", "cdbx-note", act.description));
        if (act.note) main.appendChild(el("div", "cdbx-note", act.note));

        var gMsg = state.enabled ? describeGlobalStatus(act) : "";
        if (gMsg) main.appendChild(el("div", "cdbx-state", gMsg));

        var feedback = el("div", "cdbx-sc-err");
        feedback.style.display = "none";
        main.appendChild(feedback);
        row.appendChild(main);

        var aside = el("div", "cdbx-row-aside cdbx-sc-controls");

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
        aside.appendChild(scopeSel);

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
              var newRow = host.querySelector('[data-sc-action="' + act.id + '"] .cdbx-sc-err, [data-sc-action="' + act.id + '"] .cdbx-sc-warn');
              if (newRow) {
                newRow.className = "cdbx-sc-warn";
                newRow.textContent = warn;
                newRow.style.display = "";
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
          if (!busy) {
            pill.classList.remove("cdbx-sc-bad");
            feedback.style.display = "none";
          }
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

        aside.appendChild(pill);
        row.appendChild(aside);
        actList.appendChild(row);
      });
      host.appendChild(actList);

      // 3. The keys of Quick write, on their own: the switch above is not for them
      drawHold(state.holdKeys);
      host.appendChild(holdBox);

      // 4. Linux session & compositor hotkeys
      var sessHead = el("div", "cdbx-sec-h");
      sessHead.appendChild(el("span", "cdbx-sec-t", "Linux session & compositor hotkeys"));
      host.appendChild(sessHead);

      var sessBox = el("div", "cdbx-sc-sess");
      sessBox.appendChild(el("div", null,
        sess.note || "In-app shortcuts work inside focused Claude windows on X11, XWayland, and Wayland."));
      var cliWrap = el("div", "cdbx-sc-cli");
      actions.forEach(function (act) {
        var cmd = (state.cliCommand || "claude-desktop") + " " + cliFlag + " " + act.slug;
        var cliRow = el("div", "cdbx-sc-cli-row");
        var codeEl = el("code", null, cmd);
        var copyBtn = el("button", "cdbx-btn", "Copy");
        copyBtn.type = "button";
        copyBtn.setAttribute("aria-label", "Copy CLI command for " + act.title);
        copyBtn.addEventListener("click", function () {
          copyTextWithFallback(cmd, codeEl);
        });
        cliRow.appendChild(codeEl);
        cliRow.appendChild(copyBtn);
        cliWrap.appendChild(cliRow);
      });
      sessBox.appendChild(cliWrap);
      host.appendChild(sessBox);

      // Footer: two-click Reset all + jsoncFootnote
      var hasEditableBinding = actions.some(function (a) {
        return !a.locked && (!!a.accelerator || (a.scope === "global" && !a.globalOnly));
      }) || (!!state.holdKeys && !state.holdKeys.asking && (state.holdKeys.stored === true || state.holdKeys.rows.some(function (r) { return r.canReset; })));
      var foot = el("div", "cdbx-sc-foot");
      var resetBtn = el("button", "cdbx-btn cdbx-sc-reset", "Reset all shortcuts");
      resetBtn.type = "button";
      resetBtn.disabled = !hasEditableBinding || typeof api.customShortcutsReset !== "function";
      var resetArmed = null;
      function disarmReset() {
        if (resetArmed) { clearTimeout(resetArmed); resetArmed = null; }
        resetBtn.textContent = "Reset all shortcuts";
        resetBtn.classList.remove("cdbx-armed");
      }
      resetBtn.addEventListener("click", function () {
        if (resetBtn.disabled) return;
        if (!resetArmed) {
          resetBtn.textContent = "Click again to reset all shortcuts";
          resetBtn.classList.add("cdbx-armed");
          resetArmed = setTimeout(disarmReset, 5000);
          return;
        }
        disarmReset();
        resetBtn.disabled = true;
        api.customShortcutsReset().then(function (res) {
          if (failed(res)) {
            resetBtn.disabled = false;
            toast("Could not reset shortcuts: " + reason(res), true);
            return;
          }
          toast(typeof res.said === "string" ? res.said : "Cleared editable custom shortcuts");
          draw(res);
        }, function (err) {
          resetBtn.disabled = false;
          toast("Could not reset shortcuts: " + (err && err.message ? err.message : String(err)), true);
        });
      });
      foot.appendChild(resetBtn);
      host.appendChild(foot);
      jsoncFootnote(host);
    }

    api.customShortcutsRead().then(function (res) {
      if (failed(res)) {
        status.className = "cdbx-error";
        status.textContent = "Custom shortcuts unavailable: " + reason(res);
        return;
      }
      status.remove();
      draw(res);
      // What the desktop can do is not known yet: the helper has a look, without
      // touching anything.
      if (res.holdKeys && res.holdKeys.provider === "extra" && !res.holdKeys.looked) readHold();
      if (target) {
        var hitRow = target.actionId
          ? host.querySelector('[data-sc-action="' + target.actionId + '"]')
          : null;
        if (hitRow) {
          try { hitRow.scrollIntoView({ block: "center" }); } catch (e) {}
          hitRow.classList.remove("cdbx-flash");
          void hitRow.offsetWidth;
          hitRow.classList.add("cdbx-flash");
          setTimeout(function () { hitRow.classList.remove("cdbx-flash"); }, 1400);
        } else if (target.rowTitle) {
          flashRowByTitle(panel, target.rowTitle);
        }
      }
    }, function (err) {
      status.className = "cdbx-error";
      status.textContent = "Custom shortcuts unavailable: " + (err && err.message ? err.message : String(err));
    });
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
    if (!mounted) return;
    if (mounted.panel) mounted.panel.remove();
    if (mounted.pane && mounted.pane.isConnected) {
      mounted.pane.style.display = mounted.paneDisplay;
    }
    mounted.panel = null;
    mounted.pane = null;
    releaseSelection();
  }

  function show(kind, item, target) {
    if (!mounted) return;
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

  function flashRowByTitle(panel, title) {
    if (!panel || !title) return false;
    var want = String(title).trim().toLowerCase();
    var ids = panel.querySelectorAll(".cdbx-id");
    for (var i = 0; i < ids.length; i++) {
      var txt = (ids[i].textContent || "").trim().toLowerCase();
      if (txt === want || txt.indexOf(want) === 0) {
        var row = (ids[i].closest && ids[i].closest(".cdbx-row")) || ids[i];
        try { row.scrollIntoView({ block: "center" }); } catch (e) {}
        row.classList.remove("cdbx-flash");
        void row.offsetWidth;
        row.classList.add("cdbx-flash");
        setTimeout(function () { row.classList.remove("cdbx-flash"); }, 1400);
        return true;
      }
    }
    return false;
  }

  var EXTRA_SEARCH_SECTIONS = {
    themes: {
      title: "Themes",
      keywords: "theme themes color scheme palette dark light backdrop wallpaper overlay appearance spinner"
    },
    features: {
      title: "Community Features",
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
      title: "Custom models",
      keywords: "models custom provider endpoint deepseek openrouter gateway api key web search subagent"
    },
    shortcuts: {
      title: "Custom Shortcuts",
      keywords: "keyboard shortcuts hotkey keybind voice mode read aloud speech tts global compositor quick write hold keys dictate"
    },
    flags: {
      title: "Anthropic Features",
      keywords: "anthropic feature flags growthbook rollout overrides experiments"
    },
    deploy: {
      title: "Deployment",
      keywords: "deployment 1p 3p personal enterprise third-party managed settings bedrock vertex foundry inference gateway proxy"
    }
  };

  var EXTRA_SEARCH_STATIC = [
    // Community Features - Code
    { kind: "features", title: "Sessions in the sidebar", rowTitle: "Sessions in the sidebar",
      keywords: "sessions archived archive list view all history sidebar nav chat recents" },
    { kind: "features", title: "System info in the side panel", rowTitle: "System info in the side panel",
      keywords: "system cpu memory ram disk storage space usage load temperature swap monitor side panel rail" },
    { kind: "features", title: "Temperature unit", rowTitle: "Temperature unit",
      keywords: "temperature unit fahrenheit celsius degrees cpu system info" },
    { kind: "features", title: "Panel tabs", rowTitle: "Panel tabs",
      keywords: "layout split divider resize background live preview side by side code tab" },
    { kind: "features", title: "Files quick open", rowTitle: "Files quick open",
      keywords: "ctrl+p vs code quick-open arrow keys enter file tab spaces split query files panel filter composer @ file picker index" },
    { kind: "features", title: "Diff view modes", rowTitle: "Diff view modes",
      keywords: "expand collapse all button branched from committed work latest turn scope source control git" },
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
    // Community Features - App and window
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
      keywords: "hotkey keybind voice mode speech tts read aloud dictate shortcut" },
    { kind: "features", title: "Frosted message input", rowTitle: "Frosted message input",
      keywords: "composer chat bar blur glass translucent footer strip" },
    { kind: "features", title: "Frost only the input field", rowTitle: "Frost only the input field",
      keywords: "composer chat bar blur glass translucent footer strip reply" },
    { kind: "features", title: "GitHub alert callouts", rowTitle: "GitHub alert callouts",
      keywords: "markdown alert note tip warning caution callout blockquote github admonition" },
    { kind: "features", title: "Alert icons", rowTitle: "Alert icons",
      keywords: "markdown alert callout icon glyph label" },
    { kind: "features", title: "Developer tools", rowTitle: "Developer tools",
      keywords: "chromium devtools ctrl+alt+i toggle dev tools developer_settings.json inspect" },
    // Community Features - Models and 3P
    { kind: "features", title: "Custom models", rowTitle: "Custom models",
      keywords: "endpoint subscription routing deepseek openrouter gateway model picker" },
    { kind: "features", title: "Allow non-Anthropic models", rowTitle: "Allow non-Anthropic models",
      keywords: "gpt-oss model ids filter gateway claude-3p default model fallback" },
    // Community Features - Computer Use
    { kind: "features", title: "Escape stops Computer Use", rowTitle: "Escape stops Computer Use",
      keywords: "escape esc abort stop cancel computer use hotkey" },
    // Cowork (Linux)
    { kind: "cowork", title: "Cloud Cowork", section: "cloud",
      keywords: "device key tpm dispatch cloud cowork" },
    { kind: "cowork", title: "Local Cowork VM", section: "local",
      keywords: "kvm /dev/kvm vsock /dev/vhost-vsock qemu ovmf virtiofsd local vm" },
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
    // Themes
    { kind: "themes", title: "Overlay", rowTitle: "Overlay",
      keywords: "matugen pywal wallust wallpaper generated theme merge overlay" },
    { kind: "themes", title: "Backdrop", rowTitle: "Backdrop",
      keywords: "animated svg backdrop scene frosted glass wallpaper" },
    // Deployment
    { kind: "deploy", title: "Deployment mode (1P / 3P)",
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
  // sections: "cowork" has "cloud" | "local", "cu" (Computer Use) has "status" |
  // "options"; anything else opens the page at the top. Used by the Cowork
  // header icon ("cowork") and the links between the two pages.
  // With the settings dialog mounted it opens at once;
  // otherwise it asks main to navigate this view to upstream's settings
  // (cdb-extra:open-settings, a fixed route) and leaves a pending entry the next
  // successful install() honours within PENDING_MS. No timers: the mount is
  // what finishes it.
  var PENDING_MS = 10000;
  var SECTIONS = { cowork: { cloud: true, local: true }, cu: { status: true, options: true } };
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
    show(kind, item);
    var ok = SECTIONS[kind] && SECTIONS[kind][section] === true;
    var node = ok && mounted.panel ? mounted.panel.querySelector('[data-cdbx-section="' + section + '"]') : null;
    if (node) {
      try { node.scrollIntoView({ block: "start" }); } catch (e) { /* older engines */ }
      var head = node.querySelector(".cdbx-sec-h");
      if (head) {
        head.setAttribute("tabindex", "-1");
        try { head.focus({ preventScroll: true }); } catch (e2) { head.focus(); }
      }
    }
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
