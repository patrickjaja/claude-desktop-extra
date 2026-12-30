/*
 * chat_export_page.js - page half of "Export chat". The patch puts
 * js/chat_export_format.js in front of it in one closure, so `chatExportFormat`
 * is a local name here. The chat page kit runs it and calls start / stop.
 *
 * Two ways in: an entry "Export chat" in the title menu of the open chat, and
 * the command `open` (Custom Shortcuts). Both open a small dialog; it fetches
 * the chat (read only), formats it and downloads the file, for which the app
 * shows its native "Save as" dialog. The page is not told whether the user
 * saved or cancelled there.
 *
 * The menu is upstream's (Base UI, drawn in a portal, there only while open) and
 * knows nothing of our entry. Its arrow keys go over its own items only, and
 * from a foreign element they start again at the first one, so the steps to and
 * from our entry are taken here, before upstream sees the key. Its letter keys
 * search the text of all rows; ours starts with an invisible character, so that
 * no letter finds it and upstream's own letters work as without us.
 *
 * Nothing chat-derived is logged: not the menu's label (it holds the chat
 * title), not the formatter's notes, no id. Those notes are drawn as text only.
 *
 * Anchors and "[cdb-chat-export] <key>: ..." warnings: baseline/CHAT_EXPORT_ANCHORS.md
 *
 * ES5 syntax only, ASCII only.
 */
;(function () {
  "use strict";
  if (typeof window === "undefined" || !window.__cdbChat) return;

  var LABEL = "Export chat";
  var ENTRY = "data-cdb-chat-export";
  var LEFT = "data-cdb-chat-export-left";
  var DIALOG = "data-cdb-chat-export-dialog";
  var STORE = "cdb-chat-export";
  var MENU = '[role="menu"]';
  var ITEM = '[role="menuitem"],[role="menuitemcheckbox"],[role="menuitemradio"]';
  // The live header, then the one bundled with the app. No tag name: the box around the
  // first is a <div> in the desktop app and was a <header> in a browser the day before.
  var TRIGGER = '[data-testid="chat-header"] [data-testid="chat-title-menu"],[data-testid="session-title-menu"]';
  var SHARE = '[data-testid="share-chat-trigger"]';
  var DELETE = '[data-testid="delete-session-trigger"]';
  // What carries the chat's id: a <main> in both live measurements. Not any element with
  // that attribute, a chat could show another one inside.
  var COLUMN = 'main[data-conv-id],[data-testid="chat-column"][data-conv-id]';
  var UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
  // What the copy of an item keeps, on every element of it. The rest is identity or
  // behaviour: shortcuts, counters, state.
  var KEEP = ["class", "style", "role", "data-cds", "data-cds-icon-row", "aria-hidden"];
  // Upstream looks for a row whose text starts with the typed letter (trimStart does
  // not take this one off) and then holds back its shortcuts for a second.
  var UNFOUND = "\u2060";
  var ARMED_MS = 200;        // a release this soon after the menu came is the opening click
  var LOOKS = [60, 250, 1000]; // ms after a menu appeared; a miss counts after the last
  var REVOKE_MS = 60000;       // the save dialog was measured with this delay (2026-12-29)
  var FORMATS = [["markdown", "Markdown"], ["html", "HTML"], ["json", "JSON"]];

  var kit = null, warn = null, observer = null;
  var timer = 0, looks = 0;
  var menu = null, menuTrigger = null; // the title menu that has our entry
  var live = null;                     // the open dialog

  // --- small things -----------------------------------------------------------
  function all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }
  function focus(n) { try { n.focus({ preventScroll: true }); } catch (e) {} }
  function triggers() { return all(TRIGGER).filter(kit.shown); }

  function uuidOf(pane) {
    var own = pane ? pane.getAttribute("data-conv-id") : "";
    return UUID.test(own) ? own.toLowerCase() : "";
  }
  // The chat id nearest to a node: of a box around it, else (the desktop app has the
  // title button beside the chat's column, not in it) of the one column in the smallest
  // box that has one, short of another chat's title button. "" = none, null = several.
  function nearId(node) {
    for (var n = node; n; n = n.parentElement) {
      if (n.matches("[data-conv-id]")) return uuidOf(n);
      if (triggers().some(function (t) { return t !== node && n.contains(t); })) return "";
      var columns = all(COLUMN, n).filter(kit.shown);
      if (columns.length) return columns.length === 1 ? uuidOf(columns[0]) : null;
    }
    return "";
  }
  // The chat a node belongs to, or null when that is not certain: a missing entry is
  // better than another chat saved. The address names one chat. With one title on screen
  // an id near it must not contradict the address. With more, the id has to belong to
  // that one title only, and one of the ids has to be the address: else they are stale
  // or not what they are taken for.
  function chatOf(node) {
    var id = kit.chatId(), seen = triggers(), own = node ? nearId(node) : "";
    if (!id) return null;
    if (seen.length > 1) {
      var ids = seen.map(nearId);
      return own && ids.indexOf(id) >= 0 && ids.indexOf(own) >= 0 && ids.indexOf(own) === ids.lastIndexOf(own) ? own : null;
    }
    if (own === "" && seen[0]) own = nearId(seen[0]);
    return own === "" || own === id ? id : null;
  }
  function onScreen(id) {
    var seen = triggers();
    return seen.length ? seen.some(function (t) { return chatOf(t) === id; }) : kit.chatId() === id;
  }
  function refuse() {
    var two = triggers().length > 1;
    kit.notice(two ? "Two chats are open. Use " + LABEL + " in the title menu of the one you want." :
      "It is not clear which chat is open. Open the chat again, then export it.", { ms: 5000 });
    return { opened: false, reason: two ? "two-chats" : "unclear-chat" };
  }

  // --- the menu entry ---------------------------------------------------------
  // The item ours goes after, or null.
  function placeIn(m) {
    var share = m.querySelector(SHARE);
    if (share) return share;
    var del = m.querySelector(DELETE), last = del && del.closest('[role="group"]');
    if (!last) return null;
    var groups = all('[role="group"]', m);
    var before = groups[groups.indexOf(last) - 1];
    return (before && all(ITEM, before).filter(notOurs).pop()) || null;
  }
  function notOurs(n) { return !n.hasAttribute(ENTRY); }
  function isPlain(n) {
    return n.getAttribute("role") === "menuitem" && !n.hasAttribute("aria-haspopup") && !n.matches(DELETE) &&
      !n.hasAttribute("data-disabled") && n.getAttribute("aria-disabled") !== "true" && notOurs(n);
  }
  function icon() {
    var NS = "http://www.w3.org/2000/svg";
    var svg = document.createElementNS(NS, "svg"), path = document.createElementNS(NS, "path");
    [["viewBox", "0 0 20 20"], ["width", "1em"], ["height", "1em"], ["fill", "none"], ["stroke", "currentColor"],
      ["stroke-width", "1.5"], ["stroke-linecap", "round"], ["stroke-linejoin", "round"], ["aria-hidden", "true"]
    ].forEach(function (a) { svg.setAttribute(a[0], a[1]); });
    svg.style.display = "block";
    path.setAttribute("d", "M10 3v9m0 0 3.5-3.5M10 12 6.5 8.5M3.5 13v2.5a1 1 0 0 0 1 1h11a1 1 0 0 0 1-1V13");
    svg.appendChild(path);
    return svg;
  }
  function relabel(item) {
    var walk = document.createTreeWalker(item, NodeFilter.SHOW_TEXT), texts = [], n, done = false;
    while ((n = walk.nextNode())) texts.push(n);
    texts.forEach(function (t) {
      if (!t.nodeValue.trim()) return;
      t.nodeValue = done ? "" : UNFOUND + LABEL;
      done = true;
    });
    if (!done) item.appendChild(el("span", "", UNFOUND + LABEL));
  }
  function build(model) {
    var item = model.cloneNode(true);
    [item].concat(all("*", item)).forEach(function (n) {
      Array.prototype.slice.call(n.attributes).forEach(function (a) {
        if (KEEP.indexOf(a.name) < 0) n.removeAttribute(a.name);
      });
    });
    all('[data-cds="Shortcut"],[data-cds="Badge"],kbd', item).forEach(function (n) { n.remove(); });
    var glyph = item.querySelector('[data-cds="Icon"]');
    if (glyph) glyph.textContent = "";
    relabel(item);
    if (glyph) glyph.appendChild(icon());
    var star = kit.mark({ tip: "Added by Claude Desktop Extra" });
    star.style.marginInlineStart = "auto";
    // The entry has a name already: the star is for the eye and its tooltip.
    star.removeAttribute("role");
    star.removeAttribute("aria-label");
    star.setAttribute("aria-hidden", "true");
    item.appendChild(star);
    item.setAttribute(ENTRY, "");
    item.setAttribute("aria-label", LABEL);
    item.setAttribute("tabindex", "-1");
    // As upstream's items do: the pointer moves the focus, the focus is the highlight.
    item.addEventListener("focus", function () { item.setAttribute("data-highlighted", ""); });
    item.addEventListener("blur", function () { item.removeAttribute("data-highlighted"); });
    item.addEventListener("mousemove", function () { if (document.activeElement !== item) focus(item); });
    item.addEventListener("mouseleave", function () {
      var m = item.closest(MENU);
      if (!m || document.activeElement !== item) return;
      focus(m);
      // Upstream may still light the row the arrow keys came from (see the stylesheet).
      item.setAttribute(LEFT, "");
      m.addEventListener("blur", function () { item.removeAttribute(LEFT); }, { once: true });
    });
    item.addEventListener("click", activate);
    // Press on the title button, drag here, release: upstream's items take that too.
    var born = Date.now(), pressed = false;
    item.addEventListener("mousedown", function () { pressed = true; });
    item.addEventListener("mouseup", function (e) {
      if (!pressed && e.button === 0 && Date.now() - born >= ARMED_MS) activate(e);
      pressed = false;
    });
    return item;
  }
  // A clone has no part in upstream's own closing; a synthetic Escape on the menu
  // closes it and returns the focus to the trigger (measured live 2026-12-29).
  function closeMenu() {
    if (!menu || !menu.isConnected) return;
    try {
      menu.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true, cancelable: true }));
    } catch (e) {}
  }
  function activate(ev) {
    ev.preventDefault();
    ev.stopPropagation();
    var trigger = menuTrigger, id = chatOf(trigger);
    closeMenu();
    if (id) openDialog(id, trigger);
    else refuse();
  }

  // One look at the page. Answers what is missing as [warning key, text], else null.
  // Without a key: look again, but it is no fault (somebody else's menu).
  function look() {
    var seen = triggers();
    var open = seen.filter(function (t) { return t.getAttribute("aria-expanded") === "true"; })[0];
    if (!open) {
      return !seen.length && all(MENU).some(function (m) { return kit.shown(m) && m.querySelector(DELETE); }) ?
        ["trigger", "a chat's title menu is open, but no known title button is in the page"] : [""];
    }
    // Both carry the same label. It holds the chat title: compared, never kept.
    var label = open.getAttribute("aria-label");
    var found = label && all(MENU).filter(function (m) { return kit.shown(m) && m.getAttribute("aria-label") === label; })[0];
    if (!found) return ["menu", "the title button is expanded, but no open menu belongs to it"];
    menu = found;
    menuTrigger = open;
    if (found.querySelector("[" + ENTRY + "]")) return null;
    var after = placeIn(found);
    if (!after) return ["items", "the title menu has neither the share item nor a group before the delete item"];
    var model = [after].concat(all(ITEM, after.parentElement), all(ITEM, found)).filter(isPlain)[0];
    if (!model) return ["items", "the title menu has no plain item to copy"];
    if (!chatOf(open)) return ["pane", "the page does not say for certain which chat this menu belongs to"];
    after.parentNode.insertBefore(build(model), after.nextSibling);
    return null;
  }
  function pass() {
    timer = 0;
    if (!kit.chatId()) return;
    var miss = null;
    try { miss = look(); } catch (e) { miss = ["error", "the menu entry could not be added"]; }
    if (!miss) return;
    looks++;
    if (looks < LOOKS.length) timer = setTimeout(pass, LOOKS[looks] - LOOKS[looks - 1]);
    else if (miss[0]) warn(miss[0], miss[1]);
  }
  function schedule() {
    if (timer) clearTimeout(timer);
    looks = 0;
    timer = setTimeout(pass, LOOKS[0]);
  }
  function holdsMenu(n) { return n.nodeType === 1 && (n.matches(MENU) || !!n.querySelector(MENU)); }
  function onMutations(records) {
    if (!kit.chatId()) return;
    if (menu && !menu.isConnected) menu = menuTrigger = null;
    for (var i = 0; i < records.length; i++) {
      // A new menu, or upstream drew the open one again without our entry.
      if (Array.prototype.some.call(records[i].addedNodes, holdsMenu) ||
        (menu && menu.contains(records[i].target) && !menu.querySelector("[" + ENTRY + "]"))) { schedule(); return; }
    }
  }

  // --- keys -------------------------------------------------------------------
  // On window, in the capture phase: before everything on the document and below, and
  // before listeners the page adds to window later. Those it added before run first.
  function onKey(e) {
    // Taken out of the page by somebody else: it must not go on swallowing keys.
    if (live && !live.box.isConnected) close(live, true);
    if (live) { dialogKey(e); return; }
    if (!menu || !menu.isConnected || e.ctrlKey || e.altKey || e.metaKey) return;
    var ours = menu.querySelector("[" + ENTRY + "]");
    if (!ours) return;
    var at = document.activeElement;
    if (at === ours && (e.key === "Enter" || e.key === " ")) { activate(e); return; }
    if (at !== menu && !menu.contains(at)) return;
    var items = all(ITEM, menu), n = items.length, to;
    var from = items.indexOf(at && at.closest(ITEM));
    if (e.key === "ArrowDown") to = from < 0 ? 0 : (from + 1) % n;
    else if (e.key === "ArrowUp") to = from < 0 ? n - 1 : (from - 1 + n) % n;
    else if (e.key === "Home") to = 0;
    else if (e.key === "End") to = n - 1;
    else return;
    // Every step that does not touch our entry stays upstream's. A focused item of
    // upstream's takes over from there: it is what upstream reads its position from.
    if (items[to] !== ours && at !== ours) return;
    e.preventDefault();
    e.stopPropagation();
    items[to].focus();
  }
  function stops(d) {
    return all("summary,button,input", d.box).filter(function (n) {
      return kit.shown(n) && !n.matches(":disabled") && (n.type !== "radio" || n.checked);
    });
  }
  function dialogKey(e) {
    var d = live, t = e.target;
    // Something of the page's own that opened above our dialog keeps its keys.
    if (t !== document.body && t !== document.documentElement && !d.box.contains(t)) return;
    e.stopImmediatePropagation(); // the page's own shortcuts rest while the dialog is open
    if (e.key === "Escape") { e.preventDefault(); close(d); return; }
    // A key still held down from the menu must not press a button here.
    if (e.repeat && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); return; }
    if (e.key !== "Tab") return;
    var list = stops(d), first = list[0], last = list[list.length - 1], at = document.activeElement;
    if (list.indexOf(at) < 0) { e.preventDefault(); (e.shiftKey ? last : first).focus(); }
    else if (at === (e.shiftKey ? first : last)) { e.preventDefault(); (e.shiftKey ? last : first).focus(); }
  }

  // --- the remembered choice --------------------------------------------------
  function defaults() { return { format: "markdown", allVersions: false, thinking: false, tools: false }; }
  function load() {
    try {
      var v = JSON.parse(window.localStorage.getItem(STORE));
      if (FORMATS.some(function (f) { return f[0] === v.format; }) && typeof v.allVersions === "boolean" &&
        typeof v.thinking === "boolean" && typeof v.tools === "boolean") {
        return { format: v.format, allVersions: v.allVersions, thinking: v.thinking, tools: v.tools };
      }
    } catch (e) {}
    return defaults();
  }
  function save(o) { try { window.localStorage.setItem(STORE, JSON.stringify(o)); } catch (e) {} }

  // --- the dialog -------------------------------------------------------------
  // A native modal <dialog>: the browser puts it above everything and makes the rest
  // of the page inert, so neither the pointer nor a late focus() of upstream's
  // closing menu gets out of it.
  function choice(type, name, value, text, checked) {
    var label = el("label", "cdb-cx-choice"), input = el("input");
    input.type = type;
    input.name = "cdb-cx-" + name;
    input.value = value;
    input.checked = checked;
    label.appendChild(input);
    label.appendChild(el("span", "", text));
    return { label: label, input: input };
  }
  function button(text, main, fn) {
    var b = el("button", "cdb-cx-btn" + (main ? " cdb-cx-main" : ""), text);
    b.type = "button";
    b.addEventListener("click", fn);
    return b;
  }
  function group(title, row) {
    var set = el("fieldset", "cdb-cx-set");
    set.appendChild(el("legend", "", title));
    var box = el("div", row ? "cdb-cx-row" : "");
    set.appendChild(box);
    return { set: set, box: box };
  }
  function openDialog(id, back) {
    if (live && live.box.isConnected && live.id === id) { focus(stops(live)[0] || live.box); return true; }
    if (live) close(live, true);
    var d = live = { id: id, back: back, box: el("dialog", "cdb-cx"), busy: false, bye: "" };
    try { draw(d); return true; }
    catch (e) {
      close(d, true);
      warn("dialog", "the dialog could not be opened");
      kit.notice("The export dialog could not be opened", { error: true, ms: 5000 });
      return false;
    }
  }
  function draw(d) {
    var had = load();
    d.box.setAttribute(DIALOG, "");
    d.box.setAttribute("role", "dialog");
    d.box.setAttribute("aria-modal", "true");
    d.box.setAttribute("aria-labelledby", "cdb-cx-title");
    d.box.setAttribute("aria-describedby", "cdb-cx-help");
    d.box.tabIndex = -1;
    var panel = el("div", "cdb-cx-panel");
    var title = el("h2", "cdb-cx-title", LABEL);
    title.id = "cdb-cx-title";
    title.appendChild(kit.mark());
    panel.appendChild(title);
    var help = el("p", "cdb-cx-help", "Only reads this chat. Nothing is changed on your account.");
    help.id = "cdb-cx-help";
    panel.appendChild(help);

    d.form = el("div");
    var formats = group("Format", true), options = group("Options", false);
    formats.set.setAttribute("role", "radiogroup");
    formats.set.setAttribute("aria-label", "Format");
    d.sets = [formats.set, options.set];
    d.formats = FORMATS.map(function (f) {
      var c = choice("radio", "format", f[0], f[1], f[0] === had.format);
      c.input.addEventListener("change", function () { fit(d); });
      formats.box.appendChild(c.label);
      return c.input;
    });
    function option(name, text) {
      var c = choice("checkbox", name, "1", text, had[name]);
      options.box.appendChild(c.label);
      return c.input;
    }
    d.allVersions = option("allVersions", "All versions of edited and regenerated messages");
    d.thinking = option("thinking", "Include thinking");
    d.tools = option("tools", "Include tool calls");
    d.hint = el("p", "cdb-cx-help", "JSON always includes thinking and tool calls");
    d.hint.id = "cdb-cx-hint";
    options.box.appendChild(d.hint);
    d.form.appendChild(formats.set);
    d.form.appendChild(options.set);
    panel.appendChild(d.form);

    d.say = el("p", "cdb-cx-say");
    d.say.setAttribute("role", "status");
    d.error = el("p", "cdb-cx-say cdb-cx-error");
    d.error.setAttribute("role", "alert");
    panel.appendChild(d.say);
    panel.appendChild(d.error);
    d.bar = el("div", "cdb-cx-bar");
    d.go = button("Export", true, function () { run(d); });
    d.bar.appendChild(button("Cancel", false, function () { close(d); }));
    d.bar.appendChild(d.go);
    panel.appendChild(d.bar);
    d.box.appendChild(panel);
    fit(d);

    // Both the press and the release on the backdrop: selecting text and letting go
    // outside does not close the dialog. Nor does the second press of a double click
    // on the menu entry (detail counts the presses).
    var pressed = false;
    d.box.addEventListener("mousedown", function (e) { pressed = e.target === d.box && e.detail < 2; });
    d.box.addEventListener("click", function (e) { if (pressed && e.target === d.box) close(d); });
    d.box.addEventListener("cancel", function (e) { e.preventDefault(); close(d); });
    d.box.addEventListener("close", function () { close(d); });
    document.body.appendChild(d.box);
    d.box.showModal();
    focus(stops(d)[0] || d.box);
  }
  function chosen(d) { return d.formats.filter(function (r) { return r.checked; })[0].value; }
  function fit(d) {
    var json = chosen(d) === "json";
    d.hint.hidden = !json;
    [d.thinking, d.tools].forEach(function (c) {
      c.disabled = json;
      if (json) c.setAttribute("aria-describedby", d.hint.id);
      else c.removeAttribute("aria-describedby");
    });
  }
  function close(d, silent) {
    if (live !== d) return;
    live = null;
    // Removed by somebody else while the user is elsewhere already: no focus move.
    var gone = !d.box.isConnected && document.activeElement !== document.body;
    try { d.box.close(); } catch (e) {}
    d.box.remove();
    // Upstream may have drawn the title button again meanwhile.
    var back = d.back;
    if (back && !kit.shown(back) && back.matches(TRIGGER)) back = triggers()[0];
    if (!gone && back && back !== document.body && kit.shown(back)) focus(back);
    if (d.bye && !silent) kit.notice(d.bye);
  }

  // --- the export ---------------------------------------------------------------
  function setBusy(d, on) {
    d.busy = on;
    d.sets.forEach(function (s) { s.disabled = on; });
    d.go.textContent = on ? "Exporting..." : "Export";
    d.say.textContent = on ? "Reading the chat..." : "";
    if (on) {
      d.go.setAttribute("aria-disabled", "true");
      d.go.setAttribute("aria-busy", "true");
      focus(d.go);
    } else {
      d.go.removeAttribute("aria-disabled");
      d.go.removeAttribute("aria-busy");
    }
  }
  function sentence(r) {
    var why = r.reason, code = r.status;
    if (why === "too-large") return "This chat is too large: claude.ai does not send it in one piece, so it cannot be exported.";
    if (why === "no-org") return "You do not seem to be signed in to claude.ai in this window.";
    if (code === 401) return "claude.ai does not give out this chat. Check that you are signed in, then try again.";
    // The kit asks for the organization in the cookie, which all windows share: after a
    // switch in another window it is not this chat's any more.
    if (code === 403) {
      return "claude.ai does not give out this chat for the organization in use. Switch back to the chat's organization " +
        "or reload the page, then try again.";
    }
    if (why === "network") return "claude.ai could not be reached. Check your connection, then try again.";
    if (why === "timeout") return "claude.ai did not answer in time. Try again.";
    if (code === 404) {
      return "claude.ai does not find this chat in the organization in use. If the organization was changed in another " +
        "window, switch back or reload the page, then try again. The chat may also have been deleted.";
    }
    if (code === 429) return "claude.ai is refusing requests for the moment. Try again in a few minutes.";
    if (why === "http") return "claude.ai answered with an error (HTTP " + code + "). Try again later.";
    if (why === "bad-answer") return "claude.ai sent this chat in a form that cannot be read. Try again later.";
    return "This chat could not be exported.";
  }
  function fail(d, key, text) {
    warn("export", key);
    setBusy(d, false);
    d.error.textContent = text;
  }
  var WRITING = "A reply was still being written. The file holds what claude.ai had at that moment.";
  function isWriting(id) {
    var pane = kit.transcripts().filter(function (t) { return t.id === id; })[0];
    var reply = pane && kit.newestReply({ root: pane.root });
    return !!reply && reply.writing === true; // null: the page does not tell
  }
  function run(d) {
    if (d.busy || live !== d) return;
    var o = { format: chosen(d), allVersions: d.allVersions.checked, thinking: d.thinking.checked, tools: d.tools.checked };
    save(o);
    d.error.textContent = "";
    if (!onScreen(d.id)) {
      d.error.textContent = "You have moved to another chat. Close this and start the export there.";
      return;
    }
    var early = isWriting(d.id) ? [WRITING] : []; // asked before the fetch: it may end meanwhile
    setBusy(d, true);
    kit.fetchTree(d.id).then(function (r) {
      if (live !== d) return; // cancelled or switched off meanwhile
      if (!r.ok) { fail(d, r.reason + " " + r.status, sentence(r)); return; }
      var file;
      // The message of an exception can quote the chat: only the format is reported.
      try { file = chatExportFormat.formatChatExport(r.tree, o); }
      catch (e) {
        fail(d, "format " + o.format, o.format === "json" ?
          "This chat cannot be saved as JSON: its data is nested too deeply or is too large. Choose Markdown or HTML." :
          "This chat could not be converted. Choose another format.");
        return;
      }
      download(d, file);
      finish(d, early.concat(file.stats.warnings));
    }).then(null, function () {
      if (live === d) fail(d, "unexpected", "This chat could not be exported.");
    });
  }
  // The app answers a download with its native save dialog and keeps the name. The URL
  // outlives the dialog and a switched-off feature on purpose: the download needs it.
  function download(d, file) {
    var url = URL.createObjectURL(new Blob([file.text], { type: file.mime }));
    var a = el("a");
    a.href = url;
    a.download = file.fileName;
    a.hidden = true;
    a.addEventListener("click", function (e) { e.stopPropagation(); });
    d.box.appendChild(a); // the rest of the page is inert
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, REVOKE_MS);
  }
  function finish(d, notes) {
    d.bye = "Chat ready to save"; // true for a cancel in the save dialog too
    if (!notes.length) { close(d); return; }
    // The formatter ends a long list with "and <n> more warnings".
    var more = /^and (\d+) more warnings$/.exec(notes[notes.length - 1]);
    var n = more ? notes.length - 1 + Number(more[1]) : notes.length;
    d.bye += ", with " + n + (n === 1 ? " note" : " notes");
    setBusy(d, false);
    d.form.remove();
    d.say.textContent = d.bye;
    var box = el("details"), list = el("ul", "cdb-cx-notes");
    box.open = true;
    box.appendChild(el("summary", "", "Notes"));
    notes.forEach(function (t) { list.appendChild(el("li", "", t)); });
    box.appendChild(list);
    d.bar.parentNode.insertBefore(box, d.bar);
    d.bar.textContent = "";
    var bye = button("Close", true, function () { close(d); });
    d.bar.appendChild(bye);
    focus(bye);
  }

  // --- switch and command -------------------------------------------------------
  window.__cdbChat.define("chat-export", {
    start: function (k) {
      kit = k;
      warn = kit.warner("chat-export");
      observer = new MutationObserver(onMutations);
      observer.observe(document.body, { childList: true, subtree: true });
      window.addEventListener("keydown", onKey, true);
      schedule(); // a menu may be open already
    },
    stop: function () {
      if (observer) observer.disconnect();
      window.removeEventListener("keydown", onKey, true);
      clearTimeout(timer);
      timer = 0;
      observer = menu = menuTrigger = null;
      if (live) close(live, true); // an answer that is still under way finds no dialog
      all("[" + ENTRY + "]").forEach(function (n) { n.remove(); });
    },
    commands: {
      open: function (k) {
        if (!k.chatId()) {
          k.notice("Export works in an open chat");
          return { opened: false, reason: "no-chat" };
        }
        var id = chatOf(k.transcript());
        if (!id) return refuse();
        var back = menu && menu.isConnected ? menuTrigger : document.activeElement;
        closeMenu();
        return openDialog(id, back) ? { opened: true } : { opened: false, reason: "failed" };
      }
    }
  });
})();
