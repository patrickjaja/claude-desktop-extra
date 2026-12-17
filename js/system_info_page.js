/*
 * system_info_page.js - the System section (CPU, Memory, Disk) in the Code
 * session side panel. Run by js/system_info_main.js in claude.ai pages with
 * __CDB_SYSTEM_INFO_OPTS = { enabled, unit: "F" | "C" }; a run with
 * enabled:false removes everything an earlier run added.
 *
 * The panel is remote claude.ai code. Anchors (baseline/SYSTEM_INFO_ANCHORS.md):
 * the card wrappers [data-rail-card] (environment, pullRequests = Changes,
 * connectors), with the section titles as a fallback, and the Environment
 * folder row (span[aria-label] parent + span.truncate name). A missed anchor
 * logs one "[cdb-system-info] anchor:<key>" warning and leaves the panel alone.
 *
 * ASCII only: the patch embeds this file as a string.
 */
(function () {
  "use strict";
  var OPTS = typeof __CDB_SYSTEM_INFO_OPTS === "object" && __CDB_SYSTEM_INFO_OPTS ? __CDB_SYSTEM_INFO_OPTS : { enabled: false };
  var prev = window.__cdbSystemInfo;
  if (prev && typeof prev.stop === "function") { try { prev.stop(); } catch (e) {} }
  window.__cdbSystemInfo = null;
  if (OPTS.enabled !== true) return;

  var UNIT = OPTS.unit === "C" ? "C" : "F";
  var POLL_MS = 2000;
  var CARD = "cdb-system-info";
  var KEY_COLLAPSED = "cdb-system-info-collapsed";
  var KEY_MORE = "cdb-system-info-more";
  var DEG = "\u00b0", DOT = " \u00b7 ", DASH = "\u2014";
  var AMBER = "#d9922b";
  var NS = "http://www.w3.org/2000/svg";
  var ICONS = {
    cpu: "M8 2.5v3M12 2.5v3M8 14.5v3M12 14.5v3M2.5 8h3M2.5 12h3M14.5 8h3M14.5 12h3",
    mem: "M5.5 8.5v2M8.5 8.5v2M11.5 8.5v2M14.5 8.5v2M5 13v2M8.5 13v2M11.5 13v2M15 13v2",
    disk: "M2.5 11h15"
  };

  var warned = {};
  function warn(key, msg) {
    if (warned[key]) return;
    warned[key] = true;
    try { console.warn("[cdb-system-info] " + key + ": " + msg); } catch (e) {}
  }
  function store(key, val) {
    try { if (val === undefined) return window.localStorage.getItem(key) === "1"; window.localStorage.setItem(key, val ? "1" : "0"); } catch (e) {}
    return false;
  }

  var collapsed = store(KEY_COLLAPSED);
  var more = store(KEY_MORE);
  var data = null;
  var wrap = null, refs = null;
  var timer = null, inflight = 0, observer = null, pending = null, lastEnsure = 0, buildFailedAt = 0;

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }

  function routeOk() {
    var p = document.documentElement.getAttribute("data-cdb-test-path") || location.pathname || "";
    return /\/local_[A-Za-z0-9_-]+/.test(p);
  }

  function titledSection(title) {
    var spans = document.querySelectorAll("section[data-rail-section] button[aria-expanded] > span.shrink-0");
    for (var i = 0; i < spans.length; i++) {
      if ((spans[i].textContent || "").trim() === title) return spans[i].closest("section");
    }
    return null;
  }
  // By card id first (the same in every UI language), then by English title.
  function railSection(card, title) {
    return document.querySelector('[data-rail-card="' + card + '"] section[data-rail-section]') || titledSection(title);
  }
  function cardOf(section) {
    return section ? (section.closest("[data-rail-card]") || section.parentElement) : null;
  }

  // The card our section follows: Changes ("pullRequests"), else Environment
  // when upstream hides Changes (no repository) or it is gone.
  function anchor() {
    var env = railSection("environment", "Environment");
    if (!env) return null;
    var changes = document.querySelector('[data-rail-card="pullRequests"]') || cardOf(titledSection("Changes"));
    if (changes && getComputedStyle(changes).display !== "none") return changes;
    if (!changes) warn("anchor:changes", "no Changes card; the System section follows Environment");
    return cardOf(env);
  }

  function folder() {
    var env = railSection("environment", "Environment");
    var label = env && env.querySelector('button span[aria-label^="~"], button span[aria-label^="/"]');
    if (!label) { warn("anchor:folder", "no folder row in Environment; disk use is for the home folder"); return ""; }
    var btn = label.closest("button");
    var name = btn && btn.querySelector("span.truncate");
    var parent = label.getAttribute("aria-label") || "";
    var leaf = name ? (name.textContent || "").trim() : "";
    return leaf ? parent.replace(/\/+$/, "") + "/" + leaf : parent;
  }

  // --- formatting --------------------------------------------------------------
  function gib(bytes) {
    var g = bytes / 1073741824;
    return g >= 100 ? String(Math.round(g)) : g.toFixed(1);
  }
  function temp(c) {
    return UNIT === "C" ? Math.round(c) + DEG + "C" : Math.round(c * 9 / 5 + 32) + DEG + "F";
  }
  function model(s) {
    return String(s || "").replace(/\((R|TM|C)\)/gi, "").replace(/\bCPU\b/g, "").replace(/\s+/g, " ").trim();
  }
  function level(node, pct) {
    node.classList.toggle("text-danger", pct >= 95);
    node.style.color = pct >= 85 && pct < 95 ? AMBER : "";
  }
  function paint(fill, pct) {
    fill.style.width = Math.max(0, Math.min(100, pct)) + "%";
    level(fill, pct);
    fill.style.opacity = pct >= 85 ? "1" : ".75";
  }

  // --- building ------------------------------------------------------------------
  function icon(kind) {
    var svg = document.createElementNS(NS, "svg");
    svg.setAttribute("width", "20"); svg.setAttribute("height", "20"); svg.setAttribute("viewBox", "0 0 20 20");
    svg.setAttribute("fill", "none"); svg.setAttribute("stroke", "currentColor"); svg.setAttribute("stroke-width", "1.4");
    svg.setAttribute("aria-hidden", "true");
    function add(tag, attrs) {
      var n = document.createElementNS(NS, tag);
      Object.keys(attrs).forEach(function (k) { n.setAttribute(k, attrs[k]); });
      svg.appendChild(n);
    }
    if (kind === "cpu") { add("rect", { x: "5.5", y: "5.5", width: "9", height: "9", rx: "1.5" }); add("rect", { x: "8", y: "8", width: "4", height: "4", rx: "0.5" }); }
    if (kind === "mem") add("rect", { x: "2.5", y: "6", width: "15", height: "7", rx: "1" });
    if (kind === "disk") add("rect", { x: "2.5", y: "5", width: "15", height: "10", rx: "2" });
    add("path", { d: ICONS[kind] });
    var box = el("span", "flex size-5 shrink-0 items-center justify-center text-secondary");
    box.appendChild(svg);
    return box;
  }

  function bar(height) {
    var track = el("div", "text-secondary");
    track.style.cssText = "height:" + height + "px;border-radius:" + height / 2 + "px;overflow:hidden;" +
      "background:color-mix(in srgb, currentColor 12%, transparent)";
    var fill = el("div");
    fill.style.cssText = "height:100%;width:0;background:currentColor;opacity:.75";
    track.appendChild(fill);
    return { track: track, fill: fill };
  }

  function line(text) {
    var n = el("div", "text-footnote text-secondary tabular-nums", text);
    n.style.lineHeight = "18px";
    return n;
  }

  function metric(kind, name) {
    var row = el("div", "flex w-full min-w-0");
    row.setAttribute("data-cdb-system-metric", kind);
    row.style.cssText = "gap:10px;padding:6px 8px";
    row.appendChild(icon(kind));
    var col = el("div", "flex min-w-0 flex-col");
    col.style.cssText = "flex:1;gap:6px";
    var head = el("div", "flex text-body text-primary");
    head.style.cssText = "align-items:baseline;gap:8px;line-height:20px";
    var label = el("span", "", name); label.style.flex = "1";
    var detail = el("span", "text-footnote text-secondary tabular-nums", "");
    var pct = el("span", "tabular-nums", DASH);
    head.appendChild(label); head.appendChild(detail); head.appendChild(pct);
    var b = bar(4);
    var extra = el("div", "flex flex-col");
    extra.setAttribute("data-cdb-system-detail", kind);
    extra.style.cssText = "gap:4px;padding-top:4px";
    col.appendChild(head); col.appendChild(b.track); col.appendChild(extra);
    row.appendChild(col);
    return { row: row, detail: detail, pct: pct, fill: b.fill, extra: extra };
  }

  // A header cloned from an upstream section (Connectors, else Environment) so
  // it keeps upstream's type, chevron and summary styles. cloneNode copies no
  // React props, so upstream's handlers never see clicks on it.
  function header(template) {
    var top = template.firstElementChild.cloneNode(true);
    Array.prototype.forEach.call(top.querySelectorAll("[data-rail-grip], [data-rail-grab]"), function (n) { n.remove(); });
    Array.prototype.forEach.call(top.querySelectorAll("[id], [aria-controls], [aria-describedby]"), function (n) {
      n.removeAttribute("id"); n.removeAttribute("aria-controls"); n.removeAttribute("aria-describedby");
    });
    top.removeAttribute("id");
    var btn = top.querySelector("button[aria-expanded]");
    var title = btn && btn.querySelector("span.shrink-0");
    var chevron = btn && btn.querySelector('[data-cds="Icon"]');
    var summary = btn && btn.querySelector("span.ms-auto");
    if (!btn || !title || !summary) return null;
    title.textContent = "System";
    btn.removeAttribute("data-panel-open");
    var chevronBase = chevron ? chevron.className.replace(/(^|\s)(reveal-on-hover|-rotate-90|page-rtl:rotate-90|forced-colors:overflow-clip)(?=\s|$)/g, " ").replace(/\s+/g, " ").trim() : "";
    var summaryBase = summary.className.replace(/(^|\s)invisible(?=\s|$)/g, " ").replace(/\s+/g, " ").trim();
    return { node: top, btn: btn, chevron: chevron, chevronBase: chevronBase, summary: summary, summaryBase: summaryBase };
  }

  function build() {
    var templates = [railSection("connectors", "Connectors"), railSection("environment", "Environment")];
    var template = null, h = null;
    for (var t = 0; t < templates.length && !h; t++) {
      template = templates[t];
      h = template && template.firstElementChild ? header(template) : null;
    }
    if (!h) { warn("anchor:header", "no section header to copy; the System section is not shown"); return null; }
    var moreTemplate = null;
    var buttons = document.querySelectorAll("section[data-rail-section] button");
    for (var i = 0; i < buttons.length; i++) {
      var t = (buttons[i].textContent || "").trim();
      if (t === "Show more" || t === "Show less") { moreTemplate = buttons[i]; break; }
    }

    var cardClass = ((cardOf(template) && cardOf(template).className) || "relative flex-col contents").replace(/(^|\s)(hidden|bg-page|outline-fill-accent)(?=\s|$)/g, " ").replace(/\s+/g, " ").trim();
    var card = el("div", cardClass);
    card.setAttribute("data-rail-card", CARD);
    card.setAttribute("data-cdb-system-info", "");
    var section = el("section", template.className.replace(/(^|\s)pb-sm(?=\s|$)/g, " ").replace(/\s+/g, " ").trim());
    section.setAttribute("data-rail-section", "");
    section.setAttribute("aria-label", "System");
    var panel = el("div", "flex flex-col pt-1 px-sm");
    panel.setAttribute("data-cdb-system-panel", "");

    var cpu = metric("cpu", "CPU"), mem = metric("mem", "Memory"), disk = metric("disk", "Disk");
    var cores = el("div", "flex");
    cores.setAttribute("data-cdb-system-cores", "");
    cores.style.cssText = "align-items:flex-end;gap:3px;height:20px";
    cores.setAttribute("aria-label", "Use per thread");
    var cpuModel = line(""), cpuLoad = line(""), cpuTemp = line("");
    cpuTemp.setAttribute("data-cdb-system-temp", "");
    cpu.extra.appendChild(cores); cpu.extra.appendChild(cpuModel); cpu.extra.appendChild(cpuLoad); cpu.extra.appendChild(cpuTemp);
    var memAvail = line("");
    var swapHead = line(""); swapHead.className += " flex"; swapHead.style.gap = "8px";
    var swapName = el("span", "", "Swap"); swapName.style.flex = "1";
    var swapVal = el("span", "", "");
    swapHead.appendChild(swapName); swapHead.appendChild(swapVal);
    var swapBar = bar(3);
    mem.extra.appendChild(memAvail); mem.extra.appendChild(swapHead); mem.extra.appendChild(swapBar.track);
    var diskSize = line("");
    disk.extra.appendChild(diskSize);
    var foot = line("Updates every 2 s.");
    foot.style.padding = "4px 8px 2px 38px";
    var moreBtn = el("button", moreTemplate ? moreTemplate.className : "flex min-h-list-row w-full min-w-0 items-center px-sm text-start text-secondary hover:text-primary rounded");
    moreBtn.type = "button";
    moreBtn.setAttribute("data-cdb-system-more", "");
    var moreLabel = el("span", "min-w-0 truncate", "Show more");
    moreBtn.appendChild(moreLabel);

    [cpu.row, mem.row, disk.row, foot, moreBtn].forEach(function (n) { panel.appendChild(n); });
    section.appendChild(h.node);
    section.appendChild(panel);
    card.appendChild(section);

    h.btn.addEventListener("click", function (ev) {
      ev.preventDefault(); ev.stopPropagation();
      collapsed = !collapsed; store(KEY_COLLAPSED, collapsed); render();
    });
    moreBtn.addEventListener("click", function (ev) {
      ev.preventDefault(); ev.stopPropagation();
      more = !more; store(KEY_MORE, more); render(); if (more) tick();
    });

    refs = {
      section: section, base: section.className, h: h, panel: panel, cpu: cpu, mem: mem, disk: disk, cores: cores,
      cpuModel: cpuModel, cpuLoad: cpuLoad, cpuTemp: cpuTemp, memAvail: memAvail, swapHead: swapHead, swapVal: swapVal,
      swapBar: swapBar, diskSize: diskSize, foot: foot, moreLabel: moreLabel
    };
    return card;
  }

  // --- rendering -------------------------------------------------------------------
  // style.display, not the hidden attribute: upstream's .flex utility outranks [hidden].
  function show(n, on) { n.style.display = on ? "" : "none"; }

  function render() {
    if (!refs) return;
    var r = refs, d = data;
    r.section.className = r.base + (collapsed ? "" : " pb-sm");
    r.section.toggleAttribute("data-open", !collapsed);
    r.section.toggleAttribute("data-closed", collapsed);
    r.h.btn.setAttribute("aria-expanded", collapsed ? "false" : "true");
    if (r.h.chevron) r.h.chevron.className = r.h.chevronBase + (collapsed ? " -rotate-90 page-rtl:rotate-90 forced-colors:overflow-clip" : " reveal-on-hover");
    r.h.summary.className = r.h.summaryBase + (collapsed ? "" : " invisible");
    r.h.summary.setAttribute("aria-hidden", collapsed ? "false" : "true");
    show(r.panel, !collapsed);
    [r.cpu.extra, r.mem.extra, r.disk.extra, r.foot].forEach(function (n) { show(n, more); });
    r.moreLabel.textContent = more ? "Show less" : "Show more";

    if (!d) { r.h.summary.textContent = ""; return; }
    var dk = d.disk; // null when the folder's file system did not answer in time
    r.h.summary.textContent = "CPU " + d.cpu.pct + "%" + DOT + "Mem " + Math.round(100 * d.mem.used / d.mem.total) + "%" + DOT + "Disk " + (dk ? dk.pct + "%" : DASH);

    var memPct = Math.round(100 * d.mem.used / d.mem.total);
    r.cpu.detail.textContent = "load " + d.cpu.load[0].toFixed(2);
    r.cpu.pct.textContent = d.cpu.pct + "%"; level(r.cpu.pct, d.cpu.pct); paint(r.cpu.fill, d.cpu.pct);
    r.mem.detail.textContent = gib(d.mem.used) + " / " + gib(d.mem.total) + " GiB";
    r.mem.pct.textContent = memPct + "%"; level(r.mem.pct, memPct); paint(r.mem.fill, memPct);
    r.disk.detail.textContent = dk ? gib(dk.free) + " GiB free" : "";
    r.disk.pct.textContent = dk ? dk.pct + "%" : DASH; level(r.disk.pct, dk ? dk.pct : 0); paint(r.disk.fill, dk ? dk.pct : 0);

    if (!more) return;
    var per = d.cpu.perCore || [];
    while (r.cores.childElementCount > per.length) r.cores.lastChild.remove();
    while (r.cores.childElementCount < per.length) {
      var t = bar(20).track;
      t.style.cssText += ";flex:1;max-width:6px;height:20px;border-radius:1px;display:flex;align-items:flex-end";
      t.firstChild.style.cssText = "width:100%;height:0;background:currentColor;opacity:.75";
      r.cores.appendChild(t);
    }
    per.forEach(function (p, i) {
      var f = r.cores.children[i].firstChild;
      f.style.height = Math.max(p, 5) + "%";
      level(f, p);
    });
    r.cpuModel.textContent = d.cpu.threads + " threads" + (model(d.cpu.model) ? DOT + model(d.cpu.model) : "");
    r.cpuLoad.textContent = "Load average " + d.cpu.load.map(function (v) { return v.toFixed(2); }).join(DOT);
    show(r.cpuTemp, typeof d.cpu.tempC === "number");
    r.cpuTemp.textContent = typeof d.cpu.tempC === "number" ? "Temperature " + temp(d.cpu.tempC) : "";
    r.memAvail.textContent = "Available " + gib(d.mem.available) + " GiB" + DOT + "Cache " + gib(d.mem.cache) + " GiB";
    var hasSwap = d.mem.swapTotal > 0;
    show(r.swapHead, hasSwap); show(r.swapBar.track, hasSwap);
    if (hasSwap) {
      var swapPct = Math.round(100 * d.mem.swapUsed / d.mem.swapTotal);
      r.swapVal.textContent = gib(d.mem.swapUsed) + " / " + gib(d.mem.swapTotal) + " GiB" + DOT + swapPct + "%";
      paint(r.swapBar.fill, swapPct);
    }
    r.diskSize.textContent = dk ? gib(dk.used) + " GiB used" + DOT + gib(dk.total) + " GiB size" : "Disk did not answer in time";
  }

  // --- data ------------------------------------------------------------------------
  // inflight = start time of the poll still waiting; one that never answers
  // stops blocking new polls after 8 s.
  function tick() {
    if (!wrap || !wrap.isConnected || document.visibilityState !== "visible") return;
    if (inflight && Date.now() - inflight < 8000) return;
    if (inflight) warn("stalled", "a poll did not answer in 8 s");
    var api = window.cdbExtra;
    if (!api || typeof api.systemInfoSample !== "function") { warn("bridge", "window.cdbExtra.systemInfoSample is missing"); return; }
    var mine = inflight = Date.now();
    var p;
    try { p = api.systemInfoSample(folder()); } catch (e) { inflight = 0; return; }
    Promise.resolve(p).then(function (res) {
      if (inflight === mine) inflight = 0;
      if (!res || res.ok !== true) { if (!res || res.error !== "window hidden") warn("sample", (res && res.error) || "no answer"); return; }
      data = res;
      render();
    }, function (err) {
      if (inflight === mine) inflight = 0;
      warn("sample", String((err && err.message) || err));
    });
  }

  // --- placement -------------------------------------------------------------------
  function remove() {
    if (wrap && wrap.parentNode) wrap.parentNode.removeChild(wrap);
  }

  function ensure() {
    lastEnsure = Date.now();
    if (!routeOk()) { remove(); return; }
    var a = anchor();
    if (!a || !a.parentNode) { remove(); return; }
    if (wrap && wrap.isConnected && wrap.previousElementSibling === a) return;
    if (!wrap) {
      // A failed build (no header to copy) is retried at most every 5 s.
      if (Date.now() - buildFailedAt < 5000) return;
      wrap = build();
      if (!wrap) { buildFailedAt = Date.now(); return; }
      render();
    }
    a.parentNode.insertBefore(wrap, a.nextSibling);
    tick();
  }

  function schedule() {
    if (pending) return;
    var delay = Math.max(0, 250 - (Date.now() - lastEnsure));
    pending = setTimeout(function () { pending = null; ensure(); }, delay);
  }

  function onVisibility() { if (document.visibilityState === "visible") tick(); }

  observer = new MutationObserver(function (records) {
    for (var i = 0; i < records.length; i++) {
      if (!wrap || !wrap.contains(records[i].target)) { schedule(); return; }
    }
  });
  observer.observe(document.body, { childList: true, subtree: true });
  document.addEventListener("visibilitychange", onVisibility);
  timer = setInterval(tick, POLL_MS);
  ensure();

  window.__cdbSystemInfo = {
    stop: function () {
      clearInterval(timer);
      if (pending) clearTimeout(pending);
      observer.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
      remove();
      wrap = null; refs = null;
    },
    tick: tick,
    ensure: ensure
  };
})();
