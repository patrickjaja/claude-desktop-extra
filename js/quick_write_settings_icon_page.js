/*
 * quick_write_settings_icon_page.js - what differs on Wayland, shown inside
 * upstream's own Settings > Desktop app > Quick write section (issue #394).
 * Embedded in js/quick_write_settings_icon_main.js by
 * patches/linux/fix_quick_write_settings_icon.nim and run in the page's main
 * world on every dom-ready of the main view.
 *
 * Upstream's section stays the place to configure Quick write; this file only
 * decorates it, and only where our Wayland route differs from upstream:
 *
 *   heading mark  a small rainbow "Extra" button after the "Beta" pill; it
 *                 opens and closes the panel. A dot on it (and the reason in
 *                 its tooltip and label) says that a step is open, a key was
 *                 refused or Quick write is off.
 *   panel         between the heading row and the section body: one line on
 *                 whose feature this is on Wayland, open setup
 *                 steps (command box, Copy, Check again), problems, then what
 *                 differs. It opens ONLY on a click, in every state, so
 *                 upstream's page stays as it is; Escape inside it or a second
 *                 click closes it, and closing Settings forgets it.
 *   key marks     a rainbow star left of a key dropdown that has no effect here
 *                 (keys set in the desktop's dialog), whose key was refused, or
 *                 that an own key (Settings > Extra > Custom Shortcuts) replaces;
 *                 tooltip on hover and focus, a click opens the panel.
 *
 *   choice        where two versions can run (view.route: KDE, GNOME) the panel
 *                 starts with who provides Quick write, Claude Desktop Extra or
 *                 Anthropic: two radio buttons, saved for the next start.
 *   switch        where Anthropic's own Wayland version waits for its rollout
 *                 (view.rollout) one opt-in switch for it.
 *   own block     upstream may draw no Quick write section then, so a small
 *                 heading of ours with the same mark and the text view.own stands
 *                 after the page's first section until upstream's is there.
 *
 * On X11, where our adapter does not serve the session and nothing is offered,
 * or (except for that block) where the section is absent: nothing.
 * No upstream node is changed, hidden or moved; ours are extra children.
 * All sentences come from main (__cdbEx_qwView in js/extra_settings_main.js)
 * and are written with textContent. A command is shown and copied only; "Run"
 * sends the step's id, never a command.
 *
 * Anchors (remote claude.ai code; re-check with
 * baseline/QUICK_WRITE_SETTINGS_ANCHORS.md): the section title attribute
 * [data-settings-group-title], the props {appPreferences, stringsDelivered}
 * of the section component, the row ids ending in the preference name, and the
 * row attributes [data-settings-row] / [data-settings-control]. None is text. A
 * missing one logs one "[cdb-quick-write-ui] anchor: <key>" and that part is
 * not drawn.
 */
(function () {
  "use strict";
  var existing = window.__cdbQuickWriteUi;
  if (existing && typeof existing.refresh === "function") { existing.refresh(); return; }
  // The main view is the one with our bridge; popups and helper views have none.
  var api = window.cdbExtra;
  if (!api || typeof api.quickWriteStatus !== "function") return;

  var TITLE = "[data-settings-group-title]";
  var HEADER = "[data-settings-group-header]";
  var ROW = "[data-settings-row]";
  var CONTROL = "[data-settings-control]";
  var OURS = ".cdb-qw-mark,.cdb-qw-panel,.cdb-qw-tip,.cdb-qw-own";
  var FIRST = "general-desktop"; // the first section of Settings > Desktop app
  var PAGE = /^\/settings\/desktop\/?$/;
  var PREF = { sableOtterDictateHold: "dictate", sableOtterTalkHold: "talk", sableOtterCardHold: "card" };
  var ROLES = ["dictate", "talk", "card"];
  var ROLE_NAMES = { dictate: "Dictate", talk: "Speak", card: "Type" };
  var MAX_HOPS = 60;
  var DEBOUNCE_MS = 60;
  var POLL_MS = 3000;    // only while the section is on screen
  var MAX_LINES = 5;
  var MISSING_MS = 4000; // the page may still be loading its rows

  var warned = {};
  function warn(key) {
    if (warned[key]) return;
    warned[key] = true;
    try { console.warn("[cdb-quick-write-ui] anchor: " + key); } catch (e) {}
  }

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = String(text);
    return n;
  }
  function arr(v) { return Array.isArray(v) ? v : []; }

  // ---- anchors ---------------------------------------------------------------
  function fiberProps(node, test) {
    var f = null;
    for (var k in node) if (k.indexOf("__reactFiber$") === 0) { f = node[k]; break; }
    for (var i = 0; f && i < MAX_HOPS; i++, f = f.return) {
      var p = f.memoizedProps;
      if (p && typeof p === "object" && test(p)) return p;
    }
    return null;
  }
  function isSectionProps(p) { return "appPreferences" in p && "stringsDelivered" in p; }
  function isKeyProps(p) { return typeof p.prefKey === "string" && Object.prototype.hasOwnProperty.call(PREF, p.prefKey); }

  // Upstream's section component names its groups "<id>-dictate|-write|-general".
  function sectionByGroups() {
    var groups = document.querySelectorAll('[role="group"][aria-labelledby$="-write"]');
    for (var i = 0; i < groups.length; i++) {
      var base = groups[i].getAttribute("aria-labelledby").slice(0, -"-write".length);
      var sec = groups[i].closest("section");
      if (!sec) continue;
      var has = function (tail) {
        return Array.prototype.some.call(sec.querySelectorAll('[role="group"][aria-labelledby]'), function (g) {
          return g.getAttribute("aria-labelledby") === base + tail;
        });
      };
      if (has("-general")) return sec.querySelector(TITLE);
    }
    return null;
  }
  function findTitle() {
    var titles = document.querySelectorAll(TITLE);
    for (var i = 0; i < titles.length; i++) if (fiberProps(titles[i], isSectionProps)) return titles[i];
    var t = sectionByGroups();
    // Last resort, English only: any other language draws nothing.
    for (var j = 0; !t && j < titles.length; j++) if (titles[j].textContent.trim() === "Quick write") t = titles[j];
    if (t) warn("section-props");
    return t || null;
  }

  // The row's own id ends in its preference name; then the prop, then position.
  function findRows(sec) {
    var out = {}, found = false;
    Object.keys(PREF).forEach(function (k) {
      var r = sec.querySelector('[id$="-' + k + '"]' + ROW);
      if (r) { out[PREF[k]] = r; found = true; }
    });
    if (found) return out;
    var rows = sec.querySelectorAll(ROW);
    for (var i = 0; i < rows.length; i++) {
      var p = fiberProps(rows[i], isKeyProps);
      if (p && !out[PREF[p.prefKey]]) { out[PREF[p.prefKey]] = rows[i]; found = true; }
    }
    var d = groupOf(sec, "dictate"), w = groupOf(sec, "talk");
    if (!d && !w) return out; // Dictate anywhere is off: there are no key rows
    warn("row-id");
    if (found) return out;
    if (d) out.dictate = d.querySelector(ROW);
    if (w) { var wr = w.querySelectorAll(ROW); out.talk = wr[0]; out.card = wr[1]; }
    return out;
  }
  // Upstream leaves the Dictate or the Write group out for some accounts.
  function groupOf(sec, role) {
    return sec.querySelector('[role="group"][aria-labelledby$="-' + (role === "dictate" ? "dictate" : "write") + '"]');
  }

  // ---- state -----------------------------------------------------------------
  var view = null;       // last answer of main
  var reading = false;
  var open = false;      // only a click on one of our marks opens it
  var showAll = false;   // more than MAX_LINES facts: all of them
  var busy = "";         // "check", or "run:<step id>"
  var result = "";       // the outcome line next to Check again
  var failedStep = null; // {id, text}: what Run said about a step still open
  var marks = {};        // key -> button ("head" or a role)
  var panel = null;
  var panelSig = "";
  var poll = null;
  var missing = null;
  var own = null;        // our heading where upstream has no section
  var lateSince = 0;     // since when upstream's section is due and not there
  var switchError = "";
  var routeError = "";
  var keyError = "";

  // An outcome line is for the moment: reopening starts clean.
  function close() { open = false; result = ""; failedStep = null; switchError = routeError = keyError = ""; }
  function active() { return !!view && view.ok === true && view.icon === true; }

  // ---- tooltip ---------------------------------------------------------------
  var tip = null, tipFor = null, quietFocus = false;
  function showTip(btn) {
    var text = btn.getAttribute("data-cdb-qw-tip");
    if (!text) return;
    if (!tip) { tip = el("div", "cdb-qw-tip"); tip.id = "cdb-qw-tip"; tip.setAttribute("role", "tooltip"); }
    tip.textContent = text;
    if (!tip.isConnected) document.body.appendChild(tip);
    tipFor = btn;
    btn.setAttribute("aria-describedby", tip.id);
    var b = btn.getBoundingClientRect(), t = tip.getBoundingClientRect();
    var top = b.bottom + 6;
    if (top + t.height > window.innerHeight - 8) top = Math.max(8, b.top - t.height - 6);
    tip.style.top = top + "px";
    tip.style.left = Math.max(8, Math.min(b.left + b.width / 2 - t.width / 2, window.innerWidth - t.width - 8)) + "px";
  }
  function hideTip() {
    if (tipFor) tipFor.removeAttribute("aria-describedby");
    tipFor = null;
    if (tip) tip.remove();
  }

  // ---- marks -----------------------------------------------------------------
  function makeMark(key) {
    var b = el("button", "cdb-qw-mark" + (key === "head" ? " cdb-qw-head" : " cdb-qw-key"));
    b.type = "button";
    b.setAttribute("data-cdb-qw", key);
    var star = el("span", "cdb-qw-star");
    star.setAttribute("aria-hidden", "true");
    b.appendChild(star);
    if (key === "head") b.appendChild(el("span", "cdb-qw-rainbow", "Extra"));
    if (key === "head") b.appendChild(el("span", "cdb-qw-dot")).setAttribute("aria-hidden", "true");
    b.addEventListener("mouseenter", function () { showTip(b); });
    b.addEventListener("mouseleave", hideTip);
    b.addEventListener("focus", function () { if (!quietFocus) showTip(b); });
    b.addEventListener("blur", hideTip);
    // Not swallowed: Escape on a mark still closes Settings.
    b.addEventListener("keydown", function (ev) { if (ev.key === "Escape") hideTip(); });
    b.addEventListener("click", function (ev) {
      ev.preventDefault();
      ev.stopPropagation();
      hideTip();
      if (key === "head" && open) close(); else open = true;
      apply();
      if (key !== "head" && panel && panel.isConnected) {
        try { panel.scrollIntoView({ block: "nearest" }); } catch (e) {}
        panel.focus({ preventScroll: true });
      }
    });
    return b;
  }
  // Put the mark of `key` at its place (or take it away); no write when it is
  // already right, so our own observer settles.
  function setMark(key, host, first, tipText, label) {
    var b = marks[key];
    if (!host) {
      if (b) { if (tipFor === b) hideTip(); b.remove(); delete marks[key]; }
      return null;
    }
    if (!b) b = marks[key] = makeMark(key);
    // Not data-tip: claude.ai draws a tooltip of its own for that name.
    if (b.getAttribute("data-cdb-qw-tip") !== tipText) b.setAttribute("data-cdb-qw-tip", tipText);
    if (b.getAttribute("aria-label") !== label) b.setAttribute("aria-label", label);
    if (b.parentNode !== host) {
      if (first) host.insertBefore(b, host.firstChild); else host.appendChild(b);
    }
    return b;
  }

  // ---- panel -----------------------------------------------------------------
  function copy(text, box, btn) {
    function done(t) {
      btn.textContent = t;
      setTimeout(function () { btn.textContent = "Copy"; }, 2000);
    }
    function select() {
      try {
        var r = document.createRange(), s = window.getSelection();
        r.selectNodeContents(box); s.removeAllRanges(); s.addRange(r);
      } catch (e) {}
      done("Press Ctrl+C");
    }
    try { navigator.clipboard.writeText(text).then(function () { done("Copied"); }, select); } catch (e) { select(); }
  }
  function drawPanel() {
    var steps = arr(view.setup), actions = arr(view.actions), problems = arr(view.problems), help = arr(view.help), lines = arr(view.lines);
    // Everything but the steps counts towards the few lines shown at once.
    var room = Math.max(0, MAX_LINES - (view.intro ? 1 : 0) - problems.length - help.length);
    var sig = JSON.stringify([view.desktop, view.intro, steps, actions, problems, lines, help, view.recheck, busy, result, showAll, failedStep, view.rollout, switchError, view.route, routeError, view.keysPage, view.resets, view.resetKeys, keyError]);
    if (!panel) {
      panel = el("div", "cdb-qw-panel");
      panel.id = "cdb-qw-panel";
      panel.tabIndex = -1;
      panel.setAttribute("role", "region");
      panel.setAttribute("aria-label", "Claude Desktop Extra: Quick write on this desktop");
      // Inside the open panel Escape closes the panel; anywhere else it is
      // upstream's and closes Settings.
      panel.addEventListener("keydown", function (ev) {
        if (ev.key !== "Escape") return;
        ev.preventDefault();
        ev.stopPropagation();
        close();
        apply();
        quietFocus = true;
        if (marks.head) marks.head.focus({ preventScroll: true });
        quietFocus = false;
      });
    }
    if (sig === panelSig) return;
    panelSig = sig;
    var focused = panel.contains(document.activeElement) ? document.activeElement.getAttribute("data-k") : null;
    panel.textContent = "";

    var head = el("div", "cdb-qw-title");
    head.appendChild(el("span", "cdb-qw-rainbow", "Extra"));
    head.appendChild(el("span", "", "Quick write on " + (view.desktop ? view.desktop + " (Wayland)" : "Wayland")));
    panel.appendChild(head);
    if (view.intro) panel.appendChild(el("div", "cdb-qw-line cdb-qw-intro", view.intro));

    if (view.route) drawRoute(view.route);
    if (view.rollout) drawSwitch(view.rollout);
    if ((view.route && view.route.pending === true) || (view.rollout && view.rollout.pending === true)) drawRestart();
    if (steps.length) panel.appendChild(el("div", "cdb-qw-step-h", steps.length === 1 ? "One step needed" : steps.length + " steps needed"));
    steps.forEach(function (s, i) {
      panel.appendChild(el("div", "cdb-qw-line cdb-qw-step", s.text));
      var row = el("div", "cdb-qw-cmd");
      if (typeof s.command === "string") drawCommand(row, s.command, "copy" + i);
      if (s.run === true) drawRun(row, s.id, "Run");
      if (row.firstChild) panel.appendChild(row);
      if (failedStep && failedStep.id === s.id) {
        var say = el("div", "cdb-qw-line cdb-qw-problem", failedStep.text);
        say.setAttribute("role", "status");
        panel.appendChild(say);
      }
    });
    problems.forEach(function (t) { panel.appendChild(el("div", "cdb-qw-line cdb-qw-problem", t)); });
    help.forEach(function (t) { panel.appendChild(el("div", "cdb-qw-line", t)); });
    // Possible, not needed: a plain button, no step.
    actions.forEach(function (a) {
      var row = el("div", "cdb-qw-cmd");
      drawRun(row, a.id, a.text);
      if (row.firstChild) panel.appendChild(row);
    });
    if (view.keysPage === true) drawKeys();
    if (view.recheck === true || result || busy === "check" || busy.indexOf("run:") === 0) {
      var bar = el("div", "cdb-qw-bar");
      var again = el("button", "cdb-qw-btn", busy === "check" ? "Checking..." : "Check again");
      again.type = "button";
      again.setAttribute("data-k", "again");
      if (busy) again.setAttribute("aria-disabled", "true");
      again.addEventListener("click", recheck);
      bar.appendChild(again);
      var out = el("span", "cdb-qw-result", result);
      out.setAttribute("role", "status");
      bar.appendChild(out);
      panel.appendChild(bar);
    }
    if (lines.length) {
      var ul = el("ul", "cdb-qw-list");
      ul.id = "cdb-qw-list";
      (showAll ? lines : lines.slice(0, room)).forEach(function (t) { ul.appendChild(el("li", "", t)); });
      if (ul.firstChild) panel.appendChild(ul);
      if (lines.length > room) {
        var more = el("button", "cdb-qw-btn cdb-qw-more", showAll ? "Show less" : "Show all");
        more.type = "button";
        more.setAttribute("data-k", "more");
        more.setAttribute("aria-expanded", String(showAll));
        more.addEventListener("click", function () { showAll = !showAll; apply(); });
        panel.appendChild(more);
      }
    }
    if (focused) {
      var again2 = panel.querySelector('[data-k="' + focused + '"]');
      (again2 || panel).focus({ preventScroll: true });
    }
  }

  // The button that has the helper do a step or an action, by its id.
  function drawRun(row, id, label) {
    if (typeof api.quickWriteRunSetup !== "function") return;
    var run = el("button", "cdb-qw-btn", busy === "run:" + id ? "Running..." : label);
    run.type = "button";
    run.setAttribute("data-k", "run" + id);
    // aria-disabled, not disabled: the button keeps the focus.
    if (busy) run.setAttribute("aria-disabled", "true");
    run.addEventListener("click", function () { runStep(id); });
    row.appendChild(run);
  }

  // A command as text, with Copy.
  function drawCommand(row, command, key) {
    var code = el("code", "", command);
    var btn = el("button", "cdb-qw-btn", "Copy");
    btn.type = "button";
    btn.setAttribute("data-k", key);
    btn.setAttribute("aria-label", "Copy the command");
    btn.addEventListener("click", function () { copy(command, code, btn); });
    row.appendChild(code);
    row.appendChild(btn);
  }

  // Who provides Quick write here: two radio buttons, what differs under each,
  // and what a change still needs.
  function drawRoute(rt) {
    var locked = !!rt.lock;
    var box = el("div", "cdb-qw-route");
    box.setAttribute("role", "radiogroup");
    var name = el("div", "cdb-qw-route-h", "Who provides Quick write on this desktop");
    name.id = "cdb-qw-route-name";
    box.setAttribute("aria-labelledby", name.id);
    box.appendChild(name);
    arr(rt.options).forEach(function (o) {
      var row = el("label", "cdb-qw-choice");
      var r = el("input");
      r.type = "radio";
      r.name = "cdb-qw-route";
      r.value = String(o.id);
      r.checked = o.id === rt.chosen;
      r.disabled = locked;
      r.setAttribute("data-k", "route-" + o.id);
      var said = el("span", "cdb-qw-choice-t", o.text);
      said.id = "cdb-qw-route-" + o.id;
      r.setAttribute("aria-label", String(o.name));
      r.setAttribute("aria-describedby", said.id);
      if (busy) r.setAttribute("aria-disabled", "true");
      // Drawn from main's answer only: a click that is not saved does not stay.
      r.addEventListener("click", function (ev) { if (busy) ev.preventDefault(); });
      r.addEventListener("change", function () { setRoute(o.id); });
      row.appendChild(r);
      var body = el("span", "cdb-qw-choice-b");
      body.appendChild(el("span", "cdb-qw-choice-n", o.name + (o.standard === true ? " (default)" : "")));
      body.appendChild(said);
      row.appendChild(body);
      box.appendChild(row);
    });
    panel.appendChild(box);
    if (rt.line) panel.appendChild(el("div", "cdb-qw-line cdb-qw-route-state", rt.line)).setAttribute("role", "status");
    if (routeError) panel.appendChild(el("div", "cdb-qw-line cdb-qw-problem", routeError)).setAttribute("role", "status");
    arr(rt.after).forEach(function (a, i) {
      panel.appendChild(el("div", "cdb-qw-line cdb-qw-after", a.text));
      if (typeof a.command !== "string") return;
      drawCommand(panel.appendChild(el("div", "cdb-qw-cmd")), a.command, "after" + i);
    });
  }
  function setRoute(id) {
    if (busy || typeof api.quickWriteSetRoute !== "function") return;
    busy = "route";
    routeError = "";
    apply();
    function end(r) {
      busy = "";
      if (r && r.ok === true) view = r;
      else routeError = "This could not be saved" + (r && typeof r.error === "string" && r.error ? ": " + r.error : ".");
      safeApply();
    }
    Promise.resolve().then(function () { return api.quickWriteSetRoute(id); }).then(end, function () { end(null); });
  }
  // The running app does not have a change yet.
  function drawRestart() {
    if (typeof api.appRelaunch !== "function") return;
    var bar = el("div", "cdb-qw-bar");
    var again = el("button", "cdb-qw-btn", "Restart Claude");
    again.type = "button";
    again.setAttribute("data-k", "restart");
    again.addEventListener("click", function () { api.appRelaunch(); });
    bar.appendChild(again);
    panel.appendChild(bar);
  }

  // Anthropic's own Wayland version: why Quick write is off, the switch and what
  // it says now.
  function drawSwitch(ro) {
    if (ro.off) panel.appendChild(el("div", "cdb-qw-line cdb-qw-problem", ro.off));
    var row = el("div", "cdb-qw-opt");
    var name = el("span", "", "Use Anthropic's Quick write on Wayland now");
    name.id = "cdb-qw-switch-name";
    row.appendChild(name);
    var sw = el("button", "cdb-qw-switch");
    sw.type = "button";
    sw.setAttribute("role", "switch");
    sw.setAttribute("aria-checked", String(ro.on === true));
    sw.setAttribute("aria-labelledby", name.id);
    sw.setAttribute("data-k", "switch");
    if (busy || ro.locked === true) sw.setAttribute("aria-disabled", "true");
    sw.addEventListener("click", function () { if (ro.locked !== true) setUpstream(ro.on !== true); });
    row.appendChild(sw);
    panel.appendChild(row);
    var say = el("div", "cdb-qw-line cdb-qw-switch-state", String(ro.line || "") + (ro.pending === true ? " Not applied yet." : ""));
    say.setAttribute("role", "status");
    panel.appendChild(say);
    if (switchError) panel.appendChild(el("div", "cdb-qw-line cdb-qw-problem", switchError));
  }
  function setUpstream(on) {
    if (busy || typeof api.quickWriteSetUpstream !== "function") return;
    busy = "switch";
    switchError = "";
    apply();
    function end(r) {
      busy = "";
      if (r && r.ok === true) view = r;
      else switchError = "This could not be saved" + (r && typeof r.error === "string" && r.error ? ": " + r.error : ".");
      safeApply();
    }
    Promise.resolve().then(function () { return api.quickWriteSetUpstream(on); }).then(end, function () { end(null); });
  }

  // The keys of our version: the page where they are set, and back to the menu here.
  function drawKeys() {
    var row = el("div", "cdb-qw-cmd cdb-qw-keys");
    function add(k, text, fn) {
      var b = el("button", "cdb-qw-btn", text);
      b.type = "button";
      b.setAttribute("data-k", k);
      if (busy) b.setAttribute("aria-disabled", "true");
      b.addEventListener("click", function () { if (!busy) fn(); });
      row.appendChild(b);
    }
    if (typeof window.__cdbExtraOpen === "function") add("keys", "Change the Quick write keys", function () { window.__cdbExtraOpen("shortcuts"); });
    if (typeof api.customShortcutsHoldBind === "function") arr(view.resets).forEach(function (role) {
      add("reset-" + role, ROLE_NAMES[role] + ": use " + ((view.resetKeys || {})[role] || "the key chosen here"), function () { resetKey(role); });
    });
    if (row.firstChild) panel.appendChild(row);
    if (keyError) panel.appendChild(el("div", "cdb-qw-line cdb-qw-problem", keyError)).setAttribute("role", "status");
  }
  function resetKey(role) {
    busy = "key";
    keyError = "";
    apply();
    function end(r) {
      busy = "";
      if (!r || r.ok !== true) keyError = "This could not be changed" + (r && typeof r.error === "string" && r.error ? ": " + r.error : ".");
      safeApply();
      read();
    }
    Promise.resolve().then(function () { return api.customShortcutsHoldBind(role, ""); }).then(end, function () { end(null); });
  }

  function recheck() {
    if (busy || typeof api.quickWriteRecheck !== "function") return;
    busy = "check";
    result = "";
    failedStep = null;
    apply();
    Promise.resolve().then(function () { return api.quickWriteRecheck(); }).then(function (r) {
      busy = "";
      if (!r || r.ok !== true) { result = "The check failed. Try again."; }
      else {
        view = r;
        result = r.rechecked === false ? "Restart Claude to check again."
          : arr(r.setup).length ? "Not done yet."
            : r.state === "unavailable" ? "No change." : "Done.";
      }
      apply();
    }, function () { busy = ""; result = "The check failed. Try again."; apply(); });
  }

  // Sends the id of an open step; the helper on the other side knows what to do
  // for it and asks for the password itself when one is needed.
  function runStep(id) {
    if (busy) return;
    busy = "run:" + id;
    result = "";
    failedStep = null;
    apply();
    function end(r) {
      busy = "";
      var ok = !!r && r.ok === true;
      var said = ok && typeof r.message === "string" ? r.message : "";
      if (ok) view = r;
      var still = arr(view && view.setup).some(function (s) { return s.id === id; });
      if (ok && r.done === true && !still) result = !said || said === "Done." ? "Done." : "Done. " + said;
      else if (ok && r.resting === true && still) failedStep = { id: id, text: "Wait a few seconds, then try again." };
      else if (ok && r.cancelled === true) result = ""; // the user said no: nothing to report
      else if (still) failedStep = { id: id, text: said || "This did not work. Try again." };
      else result = said || "Not done yet.";
      apply();
    }
    Promise.resolve().then(function () { return api.quickWriteRunSetup(id); }).then(end, function () { end(null); });
  }

  // ---- drawing ---------------------------------------------------------------
  function removeAll() {
    ["head"].concat(ROLES).forEach(function (k) { setMark(k, null); });
    if (panel) panel.remove();
    if (own) { own.remove(); own = null; }
    hideTip();
  }
  function reset() {
    removeAll();
    if (poll) { clearInterval(poll); poll = null; }
    close();
    showAll = false;
    panelSig = "";
    lateSince = 0;
  }

  // Our heading, in place, or null. Unless its flag is off in the running app
  // upstream may only be late with its section: it gets MISSING_MS first. A
  // heading that is there stays until upstream's comes.
  function ownBlock() {
    var first = document.getElementById(FIRST);
    if (!first || !first.parentNode) return null;
    var due = !own && !(view.rollout && view.rollout.running === false);
    if (!due) lateSince = 0;
    else {
      if (!lateSince) lateSince = Date.now();
      if (Date.now() - lateSince < MISSING_MS) return null; // the poll asks again
    }
    if (!own) {
      own = el("div", "cdb-qw-own");
      var h = own.appendChild(el("div", "cdb-qw-own-h"));
      var t = h.appendChild(el("span", "", "Quick write"));
      t.setAttribute("role", "heading");
      t.setAttribute("aria-level", "3");
      own.appendChild(el("div", "cdb-qw-own-t"));
    }
    var text = String(view.own);
    if (own.children[1].textContent !== text) own.children[1].textContent = text;
    if (first.nextSibling !== own) first.parentNode.insertBefore(own, first.nextSibling);
    return own;
  }

  // What should be on this page and is not (upstream's section is known to be
  // absent): the section while Quick write runs, or the place for our heading.
  function lost() {
    if (document.getElementById(FIRST)) return view && view.running ? "section" : "";
    var path = document.documentElement.getAttribute("data-cdb-test-path") || String(location.pathname || "");
    return active() && view.own && PAGE.test(path) ? FIRST : "";
  }

  function apply() {
    var title = document.querySelector(TITLE) ? findTitle() : null;
    var sec = title && title.closest("section");
    if (!sec) {
      if (active() && view.own && document.getElementById(FIRST)) {
        if (!poll) { poll = setInterval(read, POLL_MS); read(); }
        if (!ownBlock()) { removeAll(); return; }
        ROLES.forEach(function (role) { setMark(role, null); });
        drawHead(own.firstChild, own.children[1]);
        return;
      }
      reset();
      if (!missing && lost()) missing = setTimeout(function () {
        missing = null;
        var key = findTitle() ? "" : lost();
        if (key) warn(key);
      }, MISSING_MS);
      return;
    }
    if (!poll) { poll = setInterval(read, POLL_MS); read(); }
    if (!active()) { removeAll(); return; }

    // The row that holds the title and the "Beta" pill; a bare title otherwise.
    var next = title.nextElementSibling;
    while (next && next.matches(OURS)) next = next.nextElementSibling;
    var inRow = !!next && !next.matches("[data-settings-group-desc]");
    var header = title.closest(HEADER);
    if (!header || !sec.contains(header)) {
      warn("header");
      for (header = title; header.parentNode !== sec; ) header = header.parentNode;
    }
    drawHead(inRow ? title.parentNode : title, header);
    if (own) { own.remove(); own = null; }
    lateSince = 0;

    var wanted = view.marks && typeof view.marks === "object" ? view.marks : {};
    var rows = findRows(sec);
    ROLES.forEach(function (role) {
      var text = typeof wanted[role] === "string" ? wanted[role] : "";
      var row = rows[role];
      var host = text && row ? row.querySelector(CONTROL) : null;
      if (text && !row && groupOf(sec, role)) warn("row-" + role);
      if (text && row && !host) warn("control-" + role);
      setMark(role, host, true, text, "Extra: note on the " + ROLE_NAMES[role] + " key");
    });
  }
  // The heading mark in `host`, and the open panel right after `header`.
  function drawHead(host, header) {
    var attention = typeof view.attention === "string" ? view.attention : "";
    var what = view.route ? "Choose who provides Quick write on this desktop" : view.rollout ? "Switch on Quick write for this desktop" : "";
    var head = setMark("head", host, false,
      open ? "" : attention || what || "What is different on this desktop",
      (attention ? attention + " " : "") + "Extra: " + (what ? what.charAt(0).toLowerCase() + what.slice(1) : "what is different for Quick write on this desktop"));
    if (head.classList.contains("cdb-qw-attn") !== !!attention) head.classList.toggle("cdb-qw-attn", !!attention);
    if (head.getAttribute("aria-expanded") !== String(open)) head.setAttribute("aria-expanded", String(open));
    if (open) {
      drawPanel();
      if (header.nextSibling !== panel) header.parentNode.insertBefore(panel, header.nextSibling);
      head.setAttribute("aria-controls", panel.id);
    } else {
      if (panel) panel.remove();
      head.removeAttribute("aria-controls");
    }
  }
  function safeApply() {
    try { apply(); } catch (e) {
      warn("error");
      try { removeAll(); } catch (e2) {}
    }
  }

  function read() {
    if (reading || busy) return;
    reading = true;
    Promise.resolve().then(function () { return api.quickWriteStatus(); }).then(function (r) {
      reading = false;
      if (busy) return;
      if (r && r.ok === true) {
        // An outcome line belongs to the state it was said about.
        if (view && JSON.stringify([view.state, view.setup]) !== JSON.stringify([r.state, r.setup])) { result = ""; failedStep = null; }
        view = r;
      } else { view = null; warn("status"); }
      start();
      safeApply();
    }, function () { reading = false; view = null; warn("status"); start(); safeApply(); });
  }

  // ---- observers ---------------------------------------------------------------
  // `outer` only answers "did Settings open or close": element insertions
  // anywhere, one selector. `inner` follows the open Settings dialog and is
  // disconnected when it goes. Neither exists on X11 or without the adapter.
  var outer = null, inner = null, watched = null, timer = null, outerTimer = null;
  function ours(n) { return n.nodeType === 1 && n.matches(OURS); }
  function foreign(records) {
    return records.some(function (r) {
      if (r.target.nodeType === 1 && r.target.closest(OURS)) return false;
      return Array.prototype.some.call(r.addedNodes, function (n) { return !ours(n); }) ||
        Array.prototype.some.call(r.removedNodes, function (n) { return !ours(n); });
    });
  }
  function closed() {
    if (inner) inner.disconnect();
    inner = null; watched = null;
    if (timer) { clearTimeout(timer); timer = null; }
    if (missing) { clearTimeout(missing); missing = null; }
    reset();
  }
  function look() {
    if (watched && watched.isConnected && watched.querySelector(TITLE)) return;
    if (watched) closed();
    var t = document.querySelector(TITLE);
    if (!t) return;
    watched = t.closest('[role="dialog"]') || t.closest("main") || document.body;
    inner = new MutationObserver(function (records) {
      if (timer || !foreign(records)) return;
      timer = setTimeout(function () { timer = null; look(); if (watched) safeApply(); }, DEBOUNCE_MS);
    });
    inner.observe(watched, { childList: true, subtree: true });
    safeApply();
  }
  function start() {
    if (outer || (view && !active())) return;
    outer = new MutationObserver(function (records) {
      if (outerTimer) return;
      var hit = watched ? !watched.isConnected : records.some(function (r) {
        return Array.prototype.some.call(r.addedNodes, function (n) { return n.nodeType === 1; });
      });
      if (hit) outerTimer = setTimeout(function () { outerTimer = null; look(); }, DEBOUNCE_MS);
    });
    outer.observe(document.body, { childList: true, subtree: true });
    look();
  }

  window.__cdbQuickWriteUi = {
    refresh: read,
    state: function () {
      return { watching: !!outer, settingsOpen: !!watched, polling: !!poll, open: open,
        view: view && view.state, marks: Object.keys(marks), panel: !!(panel && panel.isConnected), warned: Object.keys(warned) };
    }
  };
  read();
})();
